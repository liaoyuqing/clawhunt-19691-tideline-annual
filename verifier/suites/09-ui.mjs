import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { assert, assertEqual, assertStatus, assertApiError, sleep } from "../lib/harness.mjs";
import { createDraft, addObservation, getSurvey } from "../lib/factories.mjs";

let browser = null;

async function tryLaunch(options, label, attempts) {
  try {
    const instance = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--no-sandbox"], ...options });
    return instance;
  } catch (error) {
    attempts.push(`${label}: ${String(error.message ?? error).split("\n")[0]}`);
    return null;
  }
}

async function getBrowser() {
  if (browser) return browser;
  const attempts = [];
  const candidates = [];
  if (process.env.TL_BROWSER_EXECUTABLE) candidates.push([{ executablePath: process.env.TL_BROWSER_EXECUTABLE }, "TL_BROWSER_EXECUTABLE"]);
  if (process.platform === "win32") {
    const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push([{ executablePath: path.join(root, "Microsoft", "Edge", "Application", "msedge.exe") }, `edge:${root}`]);
      candidates.push([{ executablePath: path.join(root, "Google", "Chrome", "Application", "chrome.exe") }, `chrome:${root}`]);
    }
  } else {
    for (const candidate of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"]) {
      candidates.push([{ executablePath: candidate }, candidate]);
    }
  }
  for (const [options, label] of candidates) {
    if (options.executablePath && !fs.existsSync(options.executablePath)) continue;
    const instance = await tryLaunch(options, label, attempts);
    if (instance) { browser = instance; return browser; }
  }
  for (const channel of ["msedge", "chrome"]) {
    const instance = await tryLaunch({ channel }, channel, attempts);
    if (instance) { browser = instance; return browser; }
  }
  throw new Error("没有可用的 Chromium 内核浏览器；请安装 Edge/Chrome 或设置 TL_BROWSER_EXECUTABLE。尝试记录：" + attempts.join(" | "));
}

export async function closeUiBrowser() {
  if (browser) {
    try { await browser.close(); } catch { /* ignore */ }
    browser = null;
  }
}

async function newPage(viewport) {
  const instance = await getBrowser();
  const context = await instance.newContext({ viewport, locale: "zh-CN" });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  return { context, page };
}

async function optionValues(page, selector) {
  return page.$$eval(selector + " option", (options) => options.map((o) => o.value));
}

async function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

export default {
  id: "ui",
  title: "变更 04 · 页面交互与窄屏可操作性",
  after: closeUiBrowser,
  tests: [
    {
      id: "ui-keyboard-flow", name: "键盘筛选→新建→改期→录观察→提交", kind: "business",
      expected: "390px 窄屏下可筛选、新建草案、切换日期更新物种选项、添加 C1 繁殖观察并提交；无横向溢出",
      async run(ctx) {
        const { context, page } = await newPage({ width: 390, height: 844 });
        try {
          await page.goto(ctx.baseUrl + "/surveys", { waitUntil: "domcontentloaded" });
          await page.waitForSelector('[data-testid="survey-row"]');
          assert((await horizontalOverflow(page)) <= 1, "list page should not overflow horizontally at 390px");
          await page.selectOption("#filter-station", "S03");
          await page.selectOption("#filter-status", "submitted");
          await page.locator('[data-testid="filter-submit"]').focus();
          await page.keyboard.press("Enter");
          await page.waitForURL(/station=S03/, { timeout: 20000 });
          await page.waitForSelector('[data-testid="survey-row"]');
          const rows = await page.$$eval('[data-testid="survey-row"]', (els) => els.map((e) => ({ station: e.getAttribute("data-station"), status: e.getAttribute("data-status") })));
          assert(rows.length >= 1, "filter should show at least one S03 submitted survey");
          assert(rows.every((r) => r.station === "S03" && r.status === "submitted"), "all filtered rows must be S03/submitted");

          await page.getByRole("link", { name: "新建清单" }).click();
          await page.waitForURL(/\/surveys\/new$/);
          await page.waitForLoadState("networkidle");
          await page.fill('[data-testid="survey-date"]', "2026-10-31");
          await page.selectOption('[data-testid="protocol"]', "stationary");
          assertEqual(await page.locator('[data-testid="distance-meters"]').count(), 0, "stationary should not render distance input");
          await page.selectOption('[data-testid="protocol"]', "traveling");
          await page.waitForSelector('[data-testid="distance-meters"]');
          await page.fill('[data-testid="duration-minutes"]', "90");
          await page.fill('[data-testid="distance-meters"]', "1500");
          await page.fill('[data-testid="survey-notes"]', "UI 交互回归");
          const [createResponse] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith("/api/surveys") && r.request().method() === "POST"),
            page.click('[data-testid="save-survey"]')
          ]);
          assertEqual(createResponse.status(), 201, "UI create survey status");
          await page.waitForURL(/\/surveys\/\d+$/);
          const match = page.url().match(/\/surveys\/(\d+)$/);
          assert(match, "detail URL should contain survey id");
          const id = Number(match[1]);
          await page.waitForSelector('[data-testid="survey-status"]');
          await page.waitForLoadState("networkidle");
          assertEqual((await page.textContent('[data-testid="survey-status"]')).trim(), "草稿", "new survey status badge");

          const preCodes = await optionValues(page, '[data-testid="observation-taxon"]');
          assert(preCodes.includes("TL-042") && !preCodes.includes("TL-042A") && !preCodes.includes("TL-042B"), "pre-split taxon options must include TL-042 only");
          await page.fill('[data-testid="survey-date"]', "2026-11-01");
          await page.waitForFunction(() => {
            const select = document.querySelector('[data-testid="observation-taxon"]');
            if (!select) return false;
            const values = Array.from(select.options).map((o) => o.value);
            return values.includes("TL-042A") && values.includes("TL-042B") && !values.includes("TL-042");
          }, null, { timeout: 20000 });
          const [patchResponse] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith(`/api/surveys/${id}`) && r.request().method() === "PATCH"),
            page.click('[data-testid="save-effort"]')
          ]);
          assertEqual(patchResponse.status(), 200, "UI save effort status");
          await sleep(300);
          await page.selectOption('[data-testid="observation-taxon"]', "TL-042A");
          await page.fill('[data-testid="observation-individuals"]', "2");
          await page.selectOption('[data-testid="observation-breeding"]', "C1");
          await page.click('[data-testid="add-observation"]');
          await page.waitForSelector('[data-testid="observation-row"][data-taxon="TL-042A"]', { timeout: 20000 });
          const breedingAttr = await page.getAttribute('[data-testid="observation-row"][data-taxon="TL-042A"]', "data-breeding-code");
          assertEqual(breedingAttr, "C1", "observation row should keep C1");
          const [submitResponse] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith(`/api/surveys/${id}/submit`) && r.request().method() === "POST"),
            page.click('[data-testid="submit-survey"]')
          ]);
          assertEqual(submitResponse.status(), 200, "UI submit status");
          await page.waitForFunction(() => (document.querySelector('[data-testid="survey-status"]')?.textContent ?? "").includes("已提交"), null, { timeout: 20000 });
          assert((await page.textContent('[data-testid="effort-status"]')).includes("强度有效"), "effort badge after submit");
          assert((await horizontalOverflow(page)) <= 1, "detail page should not overflow horizontally at 390px");
          const detail = await getSurvey(ctx.http, id);
          assertEqual(detail.survey.status, "submitted", "API status after UI submit");
          const obs = detail.observations.find((o) => o.taxonCode === "TL-042A");
          assert(obs, "API observation TL-042A");
          assertEqual(obs.breedingCode, "C1", "API breedingCode after UI add");
          const shot = await ctx.screenshot(page, "ui-survey-submitted");
          return `surveyId=${id}, narrowWidth=390, submitted=true${shot ? ", screenshot=" + shot : ""}`;
        } finally {
          await context.close();
        }
      }
    },
    {
      id: "ui-error-annual-taxa", name: "提交错误提示、年报页与物种页", kind: "business",
      expected: "跨期草稿点击提交显示 TAXON_RETIRED 且仍为草稿；年报页年份切换、6 站点行与下载链接正确；TL-042 页展示未细分复合群与 2 个子种链接",
      async run(ctx) {
        const { context, page } = await newPage({ width: 1280, height: 900 });
        try {
          const survey = await createDraft(ctx.http, { surveyDate: "2026-10-31" });
          await addObservation(ctx.http, survey.id, { taxonCode: "TL-042", individuals: 1 });
          const reschedule = await ctx.http.patch(`/api/surveys/${survey.id}`, { surveyDate: "2026-11-05" });
          assertStatus(reschedule, 200, "reschedule for UI error scenario");
          await page.goto(ctx.baseUrl + `/surveys/${survey.id}`, { waitUntil: "domcontentloaded" });
          await page.waitForSelector('[data-testid="submit-survey"]');
          await page.waitForLoadState("networkidle");
          await page.click('[data-testid="submit-survey"]');
          await page.waitForSelector('[data-testid="form-error"]');
          const errorText = (await page.textContent('[data-testid="form-error"]')) ?? "";
          assert(errorText.includes("TAXON_RETIRED"), `UI submit error should show TAXON_RETIRED, got: ${errorText.slice(0, 120)}`);
          const detail = await getSurvey(ctx.http, survey.id);
          assertEqual(detail.survey.status, "draft", "survey must stay draft after UI rejected submit");

          await page.goto(ctx.baseUrl + "/annual?year=2027", { waitUntil: "domcontentloaded" });
          await page.waitForSelector('[data-testid="annual-overall"]');
          assertEqual(await page.getAttribute('[data-testid="annual-overall"]', "data-year"), "2027", "annual page year 2027");
          assertEqual(await page.locator('[data-testid="annual-station-row"]').count(), 6, "annual station rows");
          await page.fill('[data-testid="annual-year"]', "2026");
          await Promise.all([
            page.waitForURL(/year=2026/),
            page.click('[data-testid="annual-submit"]')
          ]);
          await page.waitForSelector('[data-testid="annual-overall"][data-year="2026"]');
          assert((await page.getAttribute('[data-testid="annual-csv"]', "href") ?? "").includes("year=2026"), "annual CSV link should preserve year");
          assert((await page.getAttribute('[data-testid="raw-csv"]', "href") ?? "").includes("/api/export/raw.csv"), "raw CSV link");
          const annualShot = await ctx.screenshot(page, "ui-annual-2026");

          await page.goto(ctx.baseUrl + "/taxa/TL-042", { waitUntil: "domcontentloaded" });
          const body = (await page.textContent("body")) ?? "";
          assert(body.includes("未细分"), "TL-042 page must mention 未细分 composite records");
          const childLinks = await page.locator('[data-testid="child-taxon-link"]').count();
          assertEqual(childLinks, 2, "TL-042 page child links");
          const hrefs = await page.$$eval('[data-testid="child-taxon-link"]', (els) => els.map((e) => e.getAttribute("href")));
          assert(hrefs.includes("/taxa/TL-042A") && hrefs.includes("/taxa/TL-042B"), "child links should point to TL-042A/B");
          const childRes = await page.goto(ctx.baseUrl + "/taxa/TL-042A", { waitUntil: "domcontentloaded" });
          assertEqual(childRes?.status(), 200, "TL-042A page status");
          assert(((await page.textContent("body")) ?? "").includes("东岸潮线柳莺"), "TL-042A page should show the synthetic child name");
          return `errorShown=TAXON_RETIRED, annual2026=${annualShot ?? "ok"}, childLinks=2`;
        } finally {
          await context.close();
        }
      }
    }
  ]
};
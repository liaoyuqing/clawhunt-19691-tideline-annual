# 变更 04 · 年报与导出

**来信编号**：TL-2026-04　**发件**：年鉴编辑 陆遥　**日期**：2026-12-12　**生效**：自发布起

各位：

今年开始，我们不再手工从原始表里拼数字。请提供一个年报页面和两个导出，口径由程序统一。

## 1. 年度 JSON

`GET /api/annual?year=2026`（年份必须是 2000–2100 的四位整数，缺失或非法返回 400 `BAD_YEAR`，`fields` 含 `year`）。

只纳入同时满足以下条件的清单观察：

- 清单 `status = submitted`；
- 强度按变更 01 的新规则**有效**（缺项/越界的历史提交 `legacy-incomplete` 不纳入）；
- 清单 `surveyDate` 落在该自然年。

每个站点和全体各给一组计数：

- `speciesCount`：有效叶种的去重物种数；
- `possible` / `probable` / `confirmed`：按变更 03 的六级映射，对每个物种取最高等级后互斥计数；
- `compositeRecords`：复合群父本的**观察行数**（不是物种数）；父本不计入 `speciesCount` 与繁殖分级。

站点固定 6 行并按编号升序；全体按全部纳入观察去重，不能直接把各站点数相加。JSON 顶层键为 `year`、`overall`、`stations`；`overall` 与每个站点对象都含 `speciesCount`、`possible`、`probable`、`confirmed`、`compositeRecords`，站点对象另有 `stationCode`、`stationName`。

## 2. 年度 CSV

`GET /api/annual.csv?year=2026`：与 JSON 同口径，`text/csv; charset=utf-8`，`Content-Disposition` 含 `annual-2026.csv`。表头固定 9 列：

```text
year,scope,station_code,station_name,species_count,possible,probable,confirmed,composite_records
```

先写 `scope=overall` 一行（`station_code`、`station_name` 为空），再写 6 行 `scope=station`，按站点编号升序。含逗号或引号的字段按 RFC 4180 转义。非法年份同样 400 `BAD_YEAR`。

## 3. 原始导出

`GET /api/export/raw.csv` 必须继续导出**全部观察**（草稿与已提交都在），一条观察一行，按巡护日期、清单 id、观察 id 升序。旧 10 列及顺序完全不变：

```text
survey_id,station_code,survey_date,status,observer,taxon_code,taxon_name,individuals,observation_note,survey_note
```

只在末尾追加新字段，顺序固定：

```text
protocol,duration_minutes,distance_meters,breeding_code
```

不删除旧行、不改旧列顺序、不改旧列的值；旧记录的新列为空。

## 4. 页面

新增 `/annual` 页面：可选年份并展示全体与分站点计数，提供年度 CSV 与原始 CSV 下载链接。顶部导航保留「观测清单」「物种档案」，加入「观测年报」和「原始导出」。旧页面、筛选、草稿、观察增删、提交、物种页都要保留。

## 可复现性

年报每次请求实时重算；相同数据下，年报 JSON、年度 CSV 和原始 CSV 的连续两次响应应逐字节一致（不要写随机数或当前时间戳进响应体）。

年鉴编辑 陆遥

import Link from "next/link";
import NewSurveyForm from "./NewSurveyForm";
import { listStations } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export default function NewSurveyPage() {
  const stations = listStations().map((s) => ({ code: s.code, name: s.name }));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>新建清单</h1>
          <p className="muted">先保存草稿，再进入详情录入观察；草稿允许暂缺部分字段。</p>
        </div>
        <Link className="button button-secondary" href="/surveys">返回清单</Link>
      </div>
      <NewSurveyForm stations={stations} />
    </>
  );
}

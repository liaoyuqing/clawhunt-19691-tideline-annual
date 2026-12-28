import Link from "next/link";
import { listTaxa } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export default function TaxaPage() {
  const taxa = listTaxa();
  return (
    <>
      <div className="page-head">
        <div>
          <h1>物种档案</h1>
          <p className="muted">全部鸟种均为虚构条目，用于离线演练。</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>代码</th><th>名称</th><th>类群</th><th>说明</th><th>操作</th></tr></thead>
          <tbody>
            {taxa.map((t) => (
              <tr key={t.code} data-testid="taxon-row" data-taxon={t.code}>
                <td>{t.code}</td>
                <td>{t.name}</td>
                <td>{t.groupName}</td>
                <td>{t.description}</td>
                <td><Link href={`/taxa/${t.code}`}>查看</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

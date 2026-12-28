import Link from "next/link";
import { listTaxa } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export default function TaxaPage() {
  const taxa = listTaxa();
  const childrenByParent = new Map<string, string[]>();
  for (const t of taxa) {
    if (!t.parentCode) continue;
    const list = childrenByParent.get(t.parentCode) ?? [];
    list.push(t.code);
    childrenByParent.set(t.parentCode, list);
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>物种档案</h1>
          <p className="muted">全部鸟种均为虚构条目；复合群与拆分后子种的生效日不同。</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>代码</th><th>名称</th><th>类群</th><th>类型</th><th>生效信息</th><th>说明</th><th>操作</th></tr></thead>
          <tbody>
            {taxa.map((t) => {
              const children = childrenByParent.get(t.code) ?? [];
              return (
                <tr key={t.code} data-testid="taxon-row" data-taxon={t.code}>
                  <td>{t.code}</td>
                  <td>{t.name}</td>
                  <td>{t.groupName}</td>
                  <td>{t.isLeaf ? "叶种" : "复合群"}</td>
                  <td>
                    {t.effectiveFrom ? "自 " + t.effectiveFrom + " 生效" : "长期有效"}
                    {t.retiredOn ? "；自 " + t.retiredOn + " 起停用" : "；现行有效"}
                    {children.length > 0 ? "；含子种 " + children.join("、") : ""}
                  </td>
                  <td>{t.description}</td>
                  <td><Link href={`/taxa/${t.code}`}>查看</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

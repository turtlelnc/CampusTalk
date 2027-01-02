import type { RuleIssue, RuleReview, TwinReport } from "../../../packages/contracts/src/twin";
import { tr, gatewayMessage, locale } from "./i18n";

export function amount(n: number | null) {
  return n === null ? "—" : n.toLocaleString(locale(), {maximumFractionDigits: 3});
}

const reasons: Record<RuleIssue, Parameters<typeof tr>[0]> = {
  DUPLICATE_STEP: "步骤编号重复。",
  UNKNOWN_STEP: "依赖指向不存在的步骤。",
  CYCLE: "步骤依赖形成循环。",
  MISSING_INPUT: "前置步骤没有提供所需证据。",
  PROTECTED_CONTROL: "必须保留原有核验步骤和证据。",
  NO_CASES: "该模板暂无专用案例，可排班，不能据此批准试行。",
  FALSE_PASS: "存在误放，请检查入柜时的实物证据。",
  FALSE_REJECT: "合格样本被拒，请检查判断条件和例外。",
  MISSING_EVIDENCE: "证据不足，无法完成全部判定。",
  MISSING_CHECK: "缺少核验条件。",
  NO_WORKFLOW: "没有可执行的步骤。",
  MISSING_OBSERVATION: "核验条件缺少对应的观察或采集步骤。",
  CONTROL_ORDER: "请先采集证据，再核验，最后上报。",
};

export function RuleFindings({review}: {review: RuleReview}) {
  return <div className="twinFindings">
    <strong>{review.issues.length ? tr("暂不能试行") : tr("案例核验通过")}</strong>
    {review.issues.map(issue => <p key={issue}>{tr(reasons[issue])}</p>)}
    {review.examples.map(example => <p key={example.id}>
      <code>{example.id}</code> · {tr("预期")} {example.expected === "pass" ? tr("合格") : tr("不合格")} · {tr("判定")} {example.actual === "pass" ? tr("合格") : example.actual === "fail" ? tr("不合格") : tr("需补证")}
    </p>)}
    {review.pair && <p>
      {tr("相同记录的反例")} · {review.pair.normal} / {review.pair.abnormal} · {review.pair.hidden.join(" · ")}
      <br/>{tr("能区分它们的下一项检查")} · {gatewayMessage(review.pair.nextCheck)}
    </p>}
  </div>;
}

export function TwinResults({ report }: { report: TwinReport }) {
  const { before, after, points, diff } = report;
  const p = before.review.verification, q = after.review.verification;
  const percent = (v: number) => v.toLocaleString(locale(), {style:"percent", maximumFractionDigits:1});
  const metrics: [string,string,string][] = [
    [tr("总人分钟"), amount(before.personMinutes), amount(after.personMinutes)],
    [tr("经过时间（分钟）"), amount(before.elapsed), amount(after.elapsed)],
    [tr("操作数"), amount(before.operations), amount(after.operations)],
    [tr("超时任务"), before.elapsed === null ? "—" : before.overdue.join(", ") || "0", after.elapsed === null ? "—" : after.overdue.join(", ") || "0"],
    [tr("误放"), p.total ? String(p.misplace) : "—", q.total ? String(q.misplace) : "—"],
    [tr("误拒"), p.total ? String(p.misreject) : "—", q.total ? String(q.misreject) : "—"],
    [tr("需补证"), p.total ? String(p.needs_evidence) : "—", q.total ? String(q.needs_evidence) : "—"],
    [tr("自动判定覆盖率"), p.total ? percent(p.automaticCoverage) : "—", q.total ? percent(q.automaticCoverage) : "—"],
  ];
  const peak = Math.max(1, ...[...before.members, ...after.members].map((m) => m.minutes ?? 0));
  const missing = [...new Set([...before.unstaffed,...after.unstaffed])];
  return <section className="twinResults" aria-label={tr("模拟对照")}>
    <header>
      <h3>{tr("模拟对照")} · v{report.baseVersion}</h3>
      <span className="relayMeta">{report.model} · {tr("用例集")} {q.total}</span>
    </header>
    <div className="twinSummary">
      <div>
        <span>{tr("预计净节省")}</span>
        <strong>{amount(report.netMinutes)} {tr("人分钟")}</strong>
        <small>{tr("一次性改造")} {amount(report.plan.setupMinutes)} {tr("人分钟")}</small>
      </div>
      <div>
        <span>{tr("误放")} / {tr("误拒")} / {tr("需补证")}</span>
        <strong>{q.total ? [q.misplace,q.misreject,q.needs_evidence].join(" / ") : "—"}</strong>
        <small>{tr("自动判定覆盖率")} {q.total ? percent(q.automaticCoverage) : "—"}</small>
      </div>
    </div>
    {report.taskConflict && <p className="twinWarning">{tr("任务依赖存在循环或无效引用，请调整前置任务。")}</p>}
    {missing.length > 0 && <p className="twinWarning">{tr("以下岗位缺人，无法估算")} · {missing.map(gatewayMessage).join(" · ")}</p>}
    {after.overdue.length > 0 && <p className="twinWarning">{tr("预计超时")} · {after.overdue.join(" · ")}</p>}
    <div className="twinGrid">
      <table aria-label={tr("指标对照")}>
        <thead><tr><th scope="col">{tr("指标对照")}</th><th scope="col">{tr("原流程")}</th><th scope="col">{tr("新流程")}</th></tr></thead>
        <tbody>{metrics.map(([label,a,b]) => <tr key={label}><th scope="row">{label}</th><td>{a}</td><td>{b}</td></tr>)}</tbody>
      </table>
      <div className="twinLoads">
        <h3>{tr("成员负担与预算")}</h3>
        {after.members.map((m,i) => {
          const old = before.members[i];
          const over = m.minutes !== null && m.minutes > m.budget;
          return <div key={m.id}>
            <div className="twinLine">
              <span>{m.id} · {gatewayMessage(m.role)}</span>
              <strong>{amount(old.minutes)} → {amount(m.minutes)} {tr("分钟")}</strong>
            </div>
            <div className="twinBars" aria-hidden="true">
              <span style={{width: 100*(old.minutes??0)/peak+"%"}}/>
              <span style={{width: 100*(m.minutes??0)/peak+"%"}}/>
            </div>
            <span className={over ? "twinWarning" : "relayMeta"}>
              {over ? tr("超出预算") : tr("时间预算")} {amount(over ? m.minutes! - m.budget : m.budget)} {tr("分钟")}
            </span>
            <span className="relayMeta"> · {tr("预计履职分")} {amount(old.potentialPoints)} → {amount(m.potentialPoints)}</span>
          </div>;
        })}
        <p className="relayMeta">{tr("超时或同分不同负担可能不公平，请复核分工和轮值。")}</p>
      </div>
    </div>
    <div className="twinGrid">
      {[before, after].map((side,i) => <div key={i} className="relayNote">
        <h3>{i ? tr("新流程") : tr("原流程")}</h3>
        <RuleFindings review={side.review}/>
      </div>)}
    </div>
    {report.template === "equipment-return" && <p className="relayMeta">{tr("实际核验仍需逐件记录实物编号和接收人。")}</p>}
    <details>
      <summary>{tr("步骤差异与排班")}</summary>
      <p>{tr("删除步骤")} · {diff.removed.join(", ") || "—"}　{tr("修改步骤")} · {diff.changed.join(", ") || "—"}</p>
      <p>{tr("新增依赖")} · {diff.addedDependencies.map(e=>e.join(" → ")).join(", ") || "—"}</p>
      <p>{tr("移除依赖")} · {diff.removedDependencies.map(e=>e.join(" → ")).join(", ") || "—"}</p>
      {report.roles.map(row=><p key={row.role}>{gatewayMessage(row.role)} · {amount(row.original)} → {amount(row.revised)} {tr("人分钟")}</p>)}
      <div className="twinGrid">{[before,after].map((side,i)=><div key={i}>
        <h3>{i ? tr("新流程") : tr("原流程")}</h3>
        {side.schedule.map(slot => <p key={slot.task+":"+slot.step}>
          {slot.task} · {slot.member} · {slot.step} · {amount(slot.start)}–{amount(slot.end)} {tr("分钟")}
          {slot.wait > 0 && <strong className="twinWarning"> · {tr("等待")} {amount(slot.wait)} {tr("分钟")}</strong>}
        </p>)}
      </div>)}</div>
    </details>
    <details>
      <summary>{tr("积分试算与证据")}</summary>
      <p>{tr("履职分")} {points.duty} → {report.plan.dutyPoints} · {tr("同一成员每项班务最多一次，须完成并经教师审核。")}</p>
      <p>{tr("改进分")} {points.improvement} · {tr("需有提案和两组独立试行。")}</p>
      <p>{tr("验证分")} {points.verification} · {tr("需有已完成的试行及核验依据。")}</p>
      <p>{tr("班级公共积分")} {points.public} · {tr("需有规则版本和公共目标引用。")}</p>
      <p>{tr("模拟不会入账，不改变真实积分标准。")}</p>
    </details>
  </section>;
}

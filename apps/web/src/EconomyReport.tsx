import { useState } from "react";
import {
  type Analysis,
  type Plan,
} from "../../../packages/contracts/src/economy";
import { tr, locale, gatewayMessage } from "./i18n";
import { roleLabel } from "./Classroom";

export function minutes(n: number | null) {
  return n === null
    ? "—"
    : (n / 60).toLocaleString(locale(), { maximumFractionDigits: 2 });
}
export function reason(code: string) {
  const map: Record<string, string> = {
    TRANSFER: tr("负担转嫁，超出上限"),
    NO_GAIN: tr("没有净节省"),
    RISK: tr("风险上升"),
    QUALITY: tr("质量下降"),
    SCOPE: tr("范围或周期不可比"),
    PARTICIPANTS: tr("参与范围不一致"),
    ZERO_BASELINE: tr("基线为零"),
    MISSING_QUALITY: tr("缺少质量或风险记录"),
    NOT_IN_TRIAL: tr("未处于试行或采纳阶段"),
    ECONOMY_REQUIRED: tr("待登记成本"),
    ECONOMY_UNCONFIRMED: tr("待核验"),
    INSUFFICIENT_TRIALS: tr("需要两组独立试行"),
    STALE_EVIDENCE: tr("依据已变更，请重新核验"),
    RULE_CHANGED: tr("生效规则已改变"),
    INACTIVE_MEMBER: tr("成员已离岗"),
    SAME_MEMBERS: tr("试行成员重叠"),
    SAME_GROUP_REPEATED: tr("小组重复"),
    OPEN_TRIALS: tr("仍有试行未完成"),
    UNSAFE_RULE: tr("规则未通过验证"),
    labor: tr("总人时"),
    rework: tr("返工"),
    supervision: tr("监督"),
    setup: tr("改造"),
    increase: tr("最大增量"),
    spread: tr("负担极差"),
    quality: tr("质量"),
    risk: tr("风险"),
  };
  return map[code] ?? gatewayMessage(code);
}
export function Report({ r, plan }: { r: Analysis; plan?: Plan }) {
  const [personal, setPersonal] = useState(false);
  const a = r.baseline,
    b = r.candidate;
  const max = Math.max(
    1,
    ...r.people.concat(r.roles).flatMap((v) => [v.before, v.after]),
  );
  const names = new Map(
    plan?.trials.flatMap((t) => t.members.map((m) => [m.id, m.name])),
  );
  const labels: Record<string, string> = {
    teacher: tr("班主任"),
    monitor: tr("班长"),
    student: tr("学生"),
  };
  const items = personal ? r.people : r.roles;
  const metrics = [
    ["perTask", tr("每次")],
    ["weekly", tr("每周")],
    ["elapsed", tr("经过时间")],
    ["wait", tr("等待")],
    ["communication", tr("沟通")],
    ["supervision", reason("supervision")],
    ["rework", reason("rework")],
    ["setup", reason("setup")],
    ["overlap", tr("重复区间")],
  ] as const;
  return (
    <div className="ecReport">
      <div className="ecBalance">
        <div>
          <span>{tr("原流程")}</span>
          <strong>{minutes(a.seconds)}</strong>
        </div>
        <div>
          <span>{tr("新流程")}</span>
          <strong>{minutes(b.seconds)}</strong>
        </div>
        <div>
          <span>{tr("净节省")}</span>
          <strong>{minutes(r.net)}</strong>
        </div>
      </div>
      <p>{tr("人分钟 · 原流程减新流程，改造与监督已计入。")}</p>
      {!!r.blocked.length && (
        <p className="ecRisk">{r.blocked.map(reason).join(" · ")}</p>
      )}
      {!plan && (
        <p>
          {r.frontier
            ? tr("非支配方案")
            : r.dominatedBy.length
              ? tr("被支配，较优方案") + " · " + r.dominatedBy.join(" / ")
              : tr("未入选")}
          {!!r.tradeoffs.length &&
            " · " +
              tr("其他方案占优的指标") +
              " · " +
              r.tradeoffs.map(reason).join(" / ")}
        </p>
      )}
      <div className="ecLine">
        <h4>{tr("负担变化")}</h4>
        <button
          className="outlined"
          aria-pressed={personal}
          onClick={() => setPersonal(!personal)}
        >
          {tr("按成员查看")}
        </button>
      </div>
      {items.map((v) => (
        <div key={v.key} className="ecRow">
          <span>
            {personal
              ? (names.get(v.key) ?? labels[v.key] ?? v.key)
              : plan
                ? roleLabel(v.key)
                : gatewayMessage(v.key)}
          </span>
          <div className="twinBars" aria-hidden="true">
            <span style={{ width: (100 * v.before) / max + "%" }} />
            <i style={{ width: (100 * v.after) / max + "%" }} />
          </div>
          <span>
            {minutes(v.before)} → {minutes(v.after)}{" "}
            <b className={v.delta > 0 ? "ecDelta" : ""}>
              ({v.delta > 0 ? "+" : ""}
              {minutes(v.delta)})
            </b>
          </span>
        </div>
      ))}
      <details>
        <summary>{tr("成本明细与计算依据")}</summary>
        <dl>
          {metrics.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {minutes(a[key])} → {minutes(b[key])}
              </dd>
            </div>
          ))}
          {[
            [tr("最大个人负担"), minutes(r.peak)],
            [reason("increase"), minutes(r.increase)],
            [reason("spread"), minutes(r.spread)],
            [
              tr("降幅"),
              r.rate === null ? "—" : (r.rate * 100).toFixed(1) + "%",
            ],
            [tr("回收次数"), r.paybackTasks],
            [tr("单次节省区间"), r.range?.map(minutes).join(" – ")],
            [tr("估算时间价值（分）"), r.valueCents],
            [tr("现金支出减少（分）"), r.cashDeltaCents],
            [tr("指标完整度"), r.completeness * 100 + "%"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? "—"}</dd>
            </div>
          ))}
        </dl>
        <p>{tr("同一成员的重叠工时只计一次，等待不计劳动。空值表示未知。")}</p>
      </details>
    </div>
  );
}

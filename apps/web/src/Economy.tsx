import { useState } from "react";
import { tr, gatewayMessage } from "./i18n";
import { request, key, mock } from "./api";
import { useData, Load } from "./hooks";
import type { TabProps } from "./relay-data";
import {
  dashboard,
  comparison,
  priority,
} from "../../../packages/contracts/src/economy";
import { examples } from "../../../packages/contracts/src/economy-demo";
import { Report, minutes, reason } from "./EconomyReport";
import { Editor } from "./EconomyEditor";
import { Studies } from "./EconomyStudies";
import "./economy.css";

type Props = TabProps & {
  status: (s: string) => string;
  go: (id: "twin" | "points" | "proposals" | "rules") => void;
};
function Simulation({ url, go }: { url: string; go: Props["go"] }) {
  const [time, setTime] = useState(30),
    [selected, pick] = useState(0),
    [version, reload] = useState(0);
  const templates = examples();
  const names = [tr("扫码清单直接交接"), tr("班长集中复核"), tr("双份清单")];
  const scenarios = templates.map((s, i) => ({ ...s, title: names[i] }));
  scenarios[1].candidate.runs[0].rows[1].end = time * 60;
  const result = useData(url + time + names[0], version, (s) =>
    request(url + "/compare", comparison, { scenarios }, "POST", s),
  );
  return (
    <section className="ecDemo">
      <div className="ecLine">
        <h3>{tr("数学教具交接")}</h3>
        <span>{tr("虚构模拟 · 不入账")}</span>
      </div>
      <p>{tr("12 件教具 · 归还、扫码、统计、核验、教师确认")}</p>
      <div className="ecChooser">
        {names.map((name, i) => (
          <button
            key={name}
            aria-pressed={selected === i}
            onClick={() => pick(i)}
          >
            {name}
          </button>
        ))}
      </div>
      {selected === 1 && (
        <label>
          {tr("班长用时（分钟）")}
          <select
            value={time}
            onChange={(e) => setTime(Number(e.target.value))}
          >
            {[5, 10, 15, 20, 25, 30, 35, 40].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      )}
      <Load error={result.error} retry={() => reload((v) => v + 1)}>
        {result.data && <Report r={result.data.results[selected]} />}
      </Load>
      <button className="outlined" onClick={() => go("rules")}>
        {tr("检查扫码反例")}
      </button>
    </section>
  );
}

export function Economy({ classId, version, refresh, go, status }: Props) {
  const [sort, order] = useState("labor"),
    [period, filter] = useState("all"),
    [selected, pick] = useState(""),
    [demo, simulate] = useState(mock);
  const url = "/classes/" + key(classId) + "/economy";
  const path = url + "?priority=" + sort + "&period=" + period;
  const load = useData(path, version, (s) =>
    request(path, dashboard, undefined, "GET", s),
  );
  const d = load.data,
    p = d?.plans.find((item) => item.id === selected) ?? d?.plans[0];
  const names = {
    potential: tr("待验证预期"),
    frequency: tr("频次"),
    labor: reason("labor"),
    rework: reason("rework"),
    supervision: reason("supervision"),
    handover: tr("交接异常"),
    missing: tr("缺少凭证"),
  };
  return (
    <div className="economy">
      <div className="ecLine">
        <h2>{tr("组织效率")}</h2>
        <div className="ecLine">
          {!mock && (
            <button
              className="outlined"
              aria-expanded={demo}
              onClick={() => simulate(!demo)}
            >
              {tr("数学教具交接")}
            </button>
          )}
          <button className="primary" onClick={() => go("twin")}>
            {tr("模拟新方案")}
          </button>
        </div>
      </div>
      {demo && <Simulation url={url} go={go} />}
      <Load error={load.error} retry={refresh}>
        {d && (
          <>
            <div className="ecLine">
              <h3>{tr("班级核算")}</h3>
              <label>
                {tr("记录更新范围")}
                <select value={period} onChange={(e) => filter(e.target.value)}>
                  <option value="all">{tr("全部时间")}</option>
                  <option value="week">{tr("最近 7 天")}</option>
                  <option value="month">{tr("最近 30 天")}</option>
                </select>
              </label>
            </div>
            <div className="ecBalance">
              <div>
                <span>{tr("已验证节省")}</span>
                <strong>{minutes(d.verified)}</strong>
                {tr("人分钟")}
              </div>
              <div>
                <span>{tr("待验证预期")}</span>
                <strong>{minutes(d.estimated)}</strong>
                {tr("人分钟")}
              </div>
              <div>
                <span>{tr("试行中 / 已采纳")}</span>
                <strong>
                  {d.plans.filter((p) => p.status === "trial").length} /{" "}
                  {d.plans.filter((p) => p.status === "adopted").length}
                </strong>
                {tr("负担变化")} ↑{" "}
                {
                  d.plans.filter((p) =>
                    p.current?.report.blocked.includes("TRANSFER"),
                  ).length
                }
              </div>
            </div>
            {d.truncated && (
              <p>
                {tr("仅统计最近 200 项班务、24 份提案及每项最近 100 条事件。")}
              </p>
            )}
            <div className="ecLine">
              <h3>{tr("改进机会")}</h3>
              <label>
                {tr("优先查看")}
                <select value={sort} onChange={(e) => order(e.target.value)}>
                  {priority.options.map((k) => (
                    <option key={k} value={k}>
                      {names[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!d.opportunities.length && (
              <p>{tr("还没有可核算的班务。可先模拟教具交接。")}</p>
            )}
            {d.opportunities.map((o) => (
              <details key={o.template}>
                <summary>
                  {o.template === "equipment-return"
                    ? tr("数学教具交接")
                    : gatewayMessage(o.template)}{" "}
                  · {names[priority.parse(sort)]}{" "}
                  {sort === "labor" ||
                  sort === "supervision" ||
                  sort === "potential"
                    ? minutes(o[sort]) + " " + tr("人分钟")
                    : sort === "frequency"
                      ? o.count
                      : o[sort as "missing" | "handover" | "rework"]}
                </summary>
                <p>
                  {names.frequency} {o.count} · {names.rework} {o.rework} ·{" "}
                  {names.handover} {o.handover} · {names.missing} {o.missing}
                </p>
                <p>
                  {tr("原流程")} {minutes(o.labor)} · {reason("supervision")}{" "}
                  {minutes(o.supervision)} · {reason("setup")}{" "}
                  {minutes(o.setup)} · {tr("待验证预期")} {minutes(o.potential)}{" "}
                  {tr("人分钟")} · {reason("risk")} {o.risk ?? "—"}
                </p>
                <p>
                  {o.steps.join(" → ")} · {tr("待核验")} {o.open}
                </p>
                <button
                  className="outlined"
                  onClick={() => go(o.open ? "proposals" : "twin")}
                >
                  {o.open ? tr("改进与交接") : tr("模拟新方案")}
                </button>
                <details>
                  <summary>{tr("原始记录")}</summary>
                  {o.refs.join(" · ")}
                </details>
              </details>
            ))}
            {p && (
              <section className="ecPlan">
                <h3>{tr("试行与证据")}</h3>
                <label>
                  {tr("选择提案")}
                  <select value={p.id} onChange={(e) => pick(e.target.value)}>
                    {d.plans.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title} · {status(v.status)}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  {status(p.status)} · v{p.version} → {p.title} ·{" "}
                  {tr("待验证预期")} {minutes(p.estimated)} {tr("人分钟")}
                </p>
                {p.checks && (
                  <p>
                    {tr("规则与反例")} {p.checks.total} · {tr("误放")}{" "}
                    {p.checks.misplace} · {tr("误拒")} {p.checks.misreject} ·{" "}
                    {tr("缺少凭证")} {p.checks.needs_evidence}
                  </p>
                )}
                {p.blocker && <p className="ecRisk">{reason(p.blocker)}</p>}
                {!!p.review.length && (
                  <p className="ecRisk">
                    {tr("积分待复核")} · {p.review.join(" / ")}
                  </p>
                )}
                <Editor key={p.id} plan={p} refresh={refresh} url={url} />
                <div className="ecLine">
                  <button className="outlined" onClick={() => go("proposals")}>
                    {tr("改进与交接")}
                  </button>
                  <button className="outlined" onClick={() => go("points")}>
                    {tr("班级积分")} · {p.pending.length}
                  </button>
                </div>
              </section>
            )}
            {!mock && <Studies url={url} />}
          </>
        )}
      </Load>
    </div>
  );
}

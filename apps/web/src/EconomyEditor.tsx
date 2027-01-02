import { useState, useRef } from "react";
import * as c from "../../../packages/contracts/src/economy";
import { measure } from "../../../packages/contracts/src/economy-engine";
import { tr, locale } from "./i18n";
import { useCreation } from "./relay-data";
import { key, request } from "./api";
import { Load, useData, useWrite } from "./hooks";
import { minutes, reason, Report } from "./EconomyReport";

type Props = { plan: c.Plan; url: string; refresh: () => void };
type Run = c.Scenario["baseline"]["runs"][number];
const sides = ["baseline", "candidate"] as const;
function initial(p: c.Plan, side: (typeof sides)[number]): Run[] {
  return p.trials.map((t) => ({
    trialId: t.id,
    rows: t.members.map((m) => ({
      person: m.id,
      role: m.role,
      step: p.template,
      kind: "work",
      start: 0,
      end:
        t.members.length === 1
          ? side === "baseline"
            ? t.original
            : t.revised
          : 0,
    })),
  }));
}
function Timeline({
  trial,
  run,
  change,
  base,
}: {
  trial: c.Plan["trials"][number];
  run: Run;
  change: (r: Run) => void;
  base: boolean;
}) {
  const kinds = {
    work: tr("执行"),
    communication: tr("沟通"),
    wait: tr("等待"),
    setup: reason("setup"),
    supervision: reason("supervision"),
    rework: reason("rework"),
    other: tr("其他投入"),
  };
  const rows = run.rows;
  return (
    <fieldset>
      <legend>
        {trial.group} · {tr("原始记录")}{" "}
        {minutes(base ? trial.original : trial.revised)} {tr("人分钟")}
      </legend>
      {rows.map((row, i) => {
        const update = (patch: Partial<typeof row>) =>
          change({
            ...run,
            rows: rows.map((r, j) => (i === j ? { ...r, ...patch } : r)),
          });
        return (
          <div className="ecFields" key={i}>
            <label>
              {tr("参与者")}
              <select
                value={row.person}
                onChange={(e) => {
                  const m = trial.members.find((m) => m.id === e.target.value);
                  if (m) update({ person: m.id, role: m.role });
                }}
              >
                {trial.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr("流程步骤")}
              <input
                required
                maxLength={120}
                value={row.step}
                onChange={(e) => update({ step: e.target.value })}
              />
            </label>
            <label>
              {tr("投入类型")}
              <select
                value={row.kind}
                onChange={(e) =>
                  update({ kind: e.target.value as typeof row.kind })
                }
              >
                {c.kinds
                  .filter((k) => !base || k !== "setup")
                  .map((k) => (
                    <option key={k} value={k}>
                      {kinds[k]}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {tr("开始秒数")}
              <input
                required
                type="number"
                min={0}
                max={604799}
                value={row.start}
                onChange={(e) => update({ start: Number(e.target.value) })}
              />
            </label>
            <label>
              {tr("结束秒数")}
              <input
                required
                type="number"
                min={row.start + 1}
                max={604800}
                value={row.end || ""}
                onChange={(e) => update({ end: Number(e.target.value) })}
              />
            </label>
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  change({ ...run, rows: rows.filter((_, j) => j !== i) })
                }
              >
                {tr("移除此行")}
              </button>
            )}
          </div>
        );
      })}
      {rows.length < 80 && (
        <button
          type="button"
          className="outlined"
          onClick={() =>
            change({
              ...run,
              rows: [...rows, { ...rows[0], start: rows[0].end, end: 0 }],
            })
          }
        >
          + {tr("添加投入")}
        </button>
      )}
    </fieldset>
  );
}
function Observation({
  plan,
  url,
  save,
  busy,
}: {
  plan: c.Plan;
  url: string;
  save: (s: c.Scenario, note: string) => void;
  busy: boolean;
}) {
  const old = plan.current?.scenario;
  const [alternatives, compare] = useState<c.Analysis[]>([]);
  const comparison = useWrite(() => {});
  const target = useRef<HTMLDivElement>(null);
  const [runs, setRuns] = useState(() =>
    Object.fromEntries(
      sides.map((k) => [
        k,
        initial(plan, k).map(
          (r) =>
            old?.[k].runs.find(
              (x) =>
                x.trialId === r.trialId &&
                x.rows.every((row) =>
                  plan.trials
                    .find((t) => t.id === r.trialId)
                    ?.members.some(
                      (m) => m.id === row.person && m.role === row.role,
                    ),
                ),
            ) ?? r,
        ),
      ]),
    ),
  );
  const [issue, setIssue] = useState("");
  const error = useRef<HTMLParagraphElement>(null);
  function invalid(msg: string) {
    setIssue(msg);
    requestAnimationFrame(() => error.current?.focus());
  }
  return (
    <form
      onChange={() => compare([])}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const value = (k: string) => String(data.get(k) ?? "").trim();
        const amount = (k: string) => (value(k) ? Number(value(k)) : null);
        for (const k of sides)
          for (const [i, r] of runs[k].entries()) {
            const trial = plan.trials[i];
            if (
              trial.members.some((m) => !r.rows.some((x) => x.person === m.id))
            )
              return invalid(trial.group + " · " + reason("PARTICIPANTS"));
            if (
              r.rows.some(
                (x) =>
                  x.kind === "setup" &&
                  r.rows.some(
                    (y) =>
                      y !== x &&
                      x.person === y.person &&
                      x.start < y.end &&
                      y.start < x.end,
                  ),
              )
            )
              return invalid(tr("改造时间须单独记录，不可与其他投入重叠。"));
            if (
              !old &&
              measure({ ...r, rows: r.rows.filter((x) => x.kind !== "setup") })
                .seconds !== (k === "baseline" ? trial.original : trial.revised)
            )
              return invalid(
                trial.group + " · " + tr("首次登记的人时须匹配试行记录。"),
              );
          }
        function side(k: (typeof sides)[number]) {
          return {
            scope: value("scope"),
            standard: value("standard"),
            weeks: Number(value("weeks")),
            quality: amount(k + "quality"),
            risk: amount(k + "risk"),
            modelCents: amount(k + "model"),
            serverCents: amount(k + "server"),
            runs: runs[k],
          };
        }
        const parsed = c.scenario.safeParse({
          origin: "trial",
          title: plan.title,
          goal: plan.template,
          source: value("source"),
          assumption: value("assumption"),
          maxIncrease: Number(value("limit")),
          hourlyValueCents: amount("value"),
          expectedSeconds: plan.estimated,
          baseline: side("baseline"),
          candidate: side("candidate"),
        });
        if (
          !parsed.success ||
          !c.command.shape.reason.safeParse(value("reason")).success
        )
          return invalid(tr("请核对必填项，文本不接受尖括号。"));
        setIssue("");
        if (
          old &&
          (e.nativeEvent as SubmitEvent).submitter?.id === "compare-alternative"
        ) {
          const candidate = parsed.data;
          if (
            JSON.stringify(candidate.baseline) !== JSON.stringify(old.baseline)
          )
            return invalid(reason("SCOPE"));
          comparison.run(async () => {
            const response = await request(url + "/compare", c.comparison, {
              scenarios: [
                { ...old, origin: "estimate", title: tr("当前方案") },
                {
                  ...candidate,
                  origin: "estimate",
                  title: tr("备选方案"),
                  maxIncrease: old.maxIncrease,
                },
              ],
            });
            compare(response.results);
            requestAnimationFrame(() => target.current?.focus());
          });
          return;
        }
        save(parsed.data, value("reason"));
      }}
    >
      <div className="ecFields">
        {(
          [
            ["scope", tr("可比范围"), old?.baseline.scope ?? plan.template],
            ["standard", tr("验收标准"), old?.baseline.standard],
            ["source", tr("观测来源"), old?.source],
            ["assumption", tr("可比条件"), old?.assumption],
          ] as const
        ).map(([name, label, v]) => (
          <label key={name}>
            {label}
            <input required name={name} defaultValue={v} maxLength={120} />
          </label>
        ))}
        <label>
          {tr("观察周数")}
          <input
            required
            type="number"
            name="weeks"
            min={1}
            max={52}
            defaultValue={old?.baseline.weeks}
          />
        </label>
        <label>
          {tr("负担增量上限（秒）")}
          <input
            required
            type="number"
            name="limit"
            min={0}
            max={300}
            defaultValue={old?.maxIncrease ?? 0}
          />
        </label>
      </div>
      {sides.map((k) => (
        <section key={k}>
          <h4>{k === "baseline" ? tr("原流程") : tr("新流程")}</h4>
          {runs[k].map((r, i) => (
            <Timeline
              key={r.trialId}
              trial={plan.trials[i]}
              base={k === "baseline"}
              run={r}
              change={(updated) =>
                setRuns({
                  ...runs,
                  [k]: runs[k].map((x) => (x === r ? updated : x)),
                })
              }
            />
          ))}
          <div className="ecFields">
            {(["quality", "risk"] as const).map((field) => (
              <label key={field}>
                {(k === "baseline" ? tr("原流程") : tr("新流程")) +
                  reason(field)}{" "}
                (0–100)
                <input
                  required
                  type="number"
                  min={0}
                  max={100}
                  name={k + field}
                  defaultValue={old?.[k][field] ?? ""}
                />
              </label>
            ))}
          </div>
          <details>
            <summary>{tr("可选支出（分）")}</summary>
            <div className="ecFields">
              <label>
                {tr("模型费用")}
                <input
                  name={k + "model"}
                  type="number"
                  min={0}
                  max={1e9}
                  defaultValue={old?.[k].modelCents ?? ""}
                />
              </label>
              <label>
                {tr("服务器费用")}
                <input
                  name={k + "server"}
                  type="number"
                  min={0}
                  max={1e9}
                  defaultValue={old?.[k].serverCents ?? ""}
                />
              </label>
            </div>
          </details>
        </section>
      ))}
      <label>
        {tr("非现金时间估值（分/小时，可选）")}
        <input
          type="number"
          name="value"
          min={0}
          max={1e9}
          defaultValue={old?.hourlyValueCents ?? ""}
        />
      </label>
      <label>
        {tr("登记或更正理由")}
        <input required name="reason" maxLength={120} />
      </label>
      {old && (
        <p className="ecRisk">{tr("更正会使旧结论失效，已发积分需要复核。")}</p>
      )}
      <p tabIndex={-1} ref={error} role={issue ? "alert" : undefined}>
        {issue}
      </p>
      {old && (
        <button
          className="outlined"
          id="compare-alternative"
          disabled={busy || comparison.busy}
        >
          {tr("仅比较，不更正")}
        </button>
      )}
      <button className="primary" disabled={busy || comparison.busy}>
        {old ? tr("提交更正") : tr("登记并核算")}
      </button>
      {comparison.error && <p role="alert">{comparison.error}</p>}
      {alternatives.length > 0 && (
        <div tabIndex={-1} ref={target}>
          <h4>{tr("待验证预期")}</h4>
          {alternatives.map((r) => (
            <section key={r.title}>
              <h4>
                {r.title} ·{" "}
                {r.frontier
                  ? tr("非支配方案")
                  : r.dominatedBy.join(" / ") || tr("未入选")}
              </h4>
              <Report plan={plan} r={r} />
            </section>
          ))}
        </div>
      )}
    </form>
  );
}
function History({ plan, url, refresh }: Props) {
  const [before, set] = useState<number | null>(null);
  const path =
    url +
    "/records?proposalId=" +
    key(plan.id) +
    (before ? "&before=" + before : "");
  const load = useData(path, plan.current?.revision ?? 0, (s) =>
    request(path, c.history, undefined, "GET", s),
  );
  return (
    <Load error={load.error} retry={refresh}>
      {load.data && (
        <>
          {load.data.items.map((x) => (
            <details key={x.id}>
              <summary>
                v{x.revision} ·{" "}
                {x.revision === plan.current?.revision
                  ? tr("最新记录")
                  : tr("历史记录")}{" "}
                · {minutes(x.report.net)} {tr("人分钟")}
              </summary>
              <p>
                {new Date(x.created).toLocaleString(locale())} · {x.reason} ·{" "}
                {x.scenario.source}
              </p>
              <p>{x.digest}</p>
              {x.dependencies.map((d) => (
                <p key={d.id}>
                  {d.field} · {d.id} v{d.revision} · {d.digest}
                </p>
              ))}
              {sides.map((k) => (
                <section key={k}>
                  <h4>{k === "baseline" ? tr("原流程") : tr("新流程")}</h4>
                  {x.scenario[k].runs.map((r) => (
                    <p key={r.trialId}>
                      {r.trialId} ·{" "}
                      {r.rows
                        .map((v) =>
                          [
                            v.person,
                            v.step,
                            v.kind,
                            v.start + "–" + v.end + " s",
                          ].join(" / "),
                        )
                        .join(" · ")}
                    </p>
                  ))}
                </section>
              ))}
            </details>
          ))}
          {load.data.next && (
            <button onClick={() => set(load.data?.next ?? null)}>
              {tr("更早版本")}
            </button>
          )}
          {before && (
            <button onClick={() => set(null)}>{tr("返回最新")}</button>
          )}
        </>
      )}
    </Load>
  );
}
export function Editor(props: Props) {
  const { plan, url, refresh } = props,
    current = plan.current;
  const create = useCreation(),
    { run, busy, error } = useWrite(refresh);
  const [editing, edit] = useState(!current),
    [history, show] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  function save(action: object, reason: string) {
    run(async () => {
      await create(url + "/records", {
        proposalId: plan.id,
        expected_revision: current?.revision ?? 0,
        reason,
        action,
      });
      edit(false);
      title.current?.focus();
    });
  }
  const writable =
    !plan.blocker ||
    [
      "ECONOMY_REQUIRED",
      "ECONOMY_UNCONFIRMED",
      "STALE_EVIDENCE",
      "PARTICIPANTS",
    ].includes(plan.blocker);
  return (
    <section>
      <h4 ref={title} tabIndex={-1} aria-live="polite">
        {current
          ? "v" +
            current.revision +
            " · " +
            (current.confirmed ? tr("已签认") : tr("待核验"))
          : tr("待登记成本")}
      </h4>
      {current && (
        <>
          <p>
            {current.scenario.source} · {current.scenario.baseline.scope} ·{" "}
            {current.scenario.baseline.standard} · {current.scenario.assumption}
          </p>
          <p>
            {reason("quality")} {current.scenario.baseline.quality} →{" "}
            {current.report.quality} · {reason("risk")}{" "}
            {current.scenario.baseline.risk} → {current.report.risk} ·{" "}
            {tr("负担增量上限（秒）")} {current.scenario.maxIncrease}
          </p>
          <Report r={current.report} plan={plan} />
          {!current.confirmed && !editing && (
            <p>{tr("签认前请核对原流程、改造、监督及返工，确认没有遗漏。")}</p>
          )}
          <div className="ecLine">
            <button
              className="outlined"
              aria-expanded={history}
              onClick={() => show(!history)}
            >
              {tr("证据与历史")}
            </button>
            {writable && (
              <button
                disabled={busy}
                className="outlined"
                onClick={() => edit(!editing)}
              >
                {editing ? tr("取消更正") : tr("更正工时")}
              </button>
            )}
            {!editing &&
              !current.confirmed &&
              !current.report.blocked.length &&
              plan.blocker === "ECONOMY_UNCONFIRMED" && (
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() =>
                    save(
                      {
                        kind: "confirm",
                        digest: current.digest,
                        completeLabor: true,
                      },
                      tr("核验组织成本"),
                    )
                  }
                >
                  {tr("确认本版证据")}
                </button>
              )}
          </div>
          {history && <History {...props} />}
        </>
      )}
      {writable && editing && (
        <Observation
          key={current?.revision ?? 0}
          plan={plan}
          url={url}
          save={(scenario, note) => save({ kind: "observe", scenario }, note)}
          busy={busy}
        />
      )}
      <Load error={error} retry={refresh}>
        {busy ? <p role="status">{tr("加载中…")}</p> : false}
      </Load>
    </section>
  );
}

import { useState } from "react";
import { tr } from "./i18n";
import { clientId, request } from "./api";
import {
  experiment,
  experiments,
} from "../../../packages/contracts/src/economy";
import { useCreation } from "./relay-data";
import { useWrite } from "./hooks";
export function Studies({ url }: { url: string }) {
  const [notice, set] = useState("");
  const { run, error, busy } = useWrite(() => {});
  const create = useCreation(),
    path = url + "/experiments";
  const text = {
    task: tr("任务编号"),
    scope: tr("可比范围"),
    standard: tr("验收标准"),
    source: tr("观测来源"),
    quality: tr("验收结果"),
  };
  const numbers = {
    people: tr("参与人数"),
    personSeconds: tr("实测人秒"),
    operations: tr("操作次数"),
    rework: tr("返工次数"),
    modelCents: tr("模型费用（分，可选）"),
  };
  const yes = {
    synthetic: tr("虚构数据"),
    completed: tr("任务完成"),
    ai: tr("使用了 AI"),
  };
  return (
    <details>
      <summary>{tr("对照实验")}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            fd = new FormData(form);
          const value = (k: string) => String(fd.get(k) ?? "");
          const parsed = experiment.safeParse({
            ...Object.fromEntries(fd),
            client_request_id: clientId(),
            ...Object.fromEntries(Object.keys(yes).map((k) => [k, fd.has(k)])),
            ...Object.fromEntries(
              Object.keys(numbers).map((k) => [
                k,
                value(k) ? Number(value(k)) : null,
              ]),
            ),
            start: new Date(value("start")).toISOString(),
            end: new Date(value("end")).toISOString(),
          });
          if (!parsed.success) {
            set(tr("请检查字段、起止时间和人时上限。"));
            return;
          }
          const data: Partial<typeof parsed.data> = { ...parsed.data };
          delete data.client_request_id;
          run(async () => {
            const stored = await create(path, data);
            set(tr("原始记录") + " · " + stored.id);
            form.reset();
          });
        }}
      >
        <div className="ecFields">
          <label>
            {tr("实验组")}
            <select name="group">
              {[
                "A · Excel",
                "B · " + tr("其他工具"),
                "C · AI",
                "D · CampusTalk",
              ].map((x) => (
                <option key={x} value={x[0]}>
                  {x}
                </option>
              ))}
            </select>
          </label>
          {Object.entries(text).map(([k, v]) => (
            <label key={k}>
              {v}
              <input required maxLength={120} name={k} />
            </label>
          ))}
          <label>
            {tr("开始时间")}
            <input type="datetime-local" required name="start" />
          </label>
          <label>
            {tr("结束时间")}
            <input type="datetime-local" required name="end" />
          </label>
          {Object.entries(numbers).map(([k, v]) => (
            <label key={k}>
              {v}
              <input
                type="number"
                required={k !== "modelCents"}
                min={k === "people" ? 1 : 0}
                name={k}
              />
            </label>
          ))}
          <label>
            {tr("匿名反馈")}
            <input maxLength={500} name="feedback" />
          </label>
        </div>
        <div className="ecLine">
          {Object.entries(yes).map(([k, v]) => (
            <label key={k} className="check">
              <input
                type="checkbox"
                defaultChecked={k === "synthetic"}
                name={k}
              />
              {v}
            </label>
          ))}
        </div>
        <div className="ecLine">
          <button className="primary" disabled={busy}>
            {tr("保存实验记录")}
          </button>
          <button
            className="outlined"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const data = await request(path, experiments);
                const a = document.createElement("a");
                a.download = "campustalk-study.json";
                a.href = URL.createObjectURL(
                  new Blob([JSON.stringify(data, null, 2)], {
                    type: "application/json",
                  }),
                );
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              })
            }
          >
            {tr("导出最近 200 条 JSON")}
          </button>
        </div>
        <p role="status">{notice}</p>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}

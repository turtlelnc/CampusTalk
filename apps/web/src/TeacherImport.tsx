import { tr } from "./i18n";
import { useState } from "react";
import { z } from "zod";
import { request, list, key } from "./api";
import { id, model } from "./protocol";
import { useData, useWrite } from "./hooks";
const preview = z.object({
  id,
  ai: z.boolean(),
  items: z.array(z.object({ username: id, name: z.string() })),
});
const result = z.object({
  items: z.array(
    z.object({
      username: id,
      password: z.string(),
      pending: z.array(z.string()),
    }),
  ),
});
export function TeacherImport() {
  const { data } = useData("importModels", 0, (signal) =>
    list("/models", model, signal),
  );
  const [batch, show] = useState<z.infer<typeof preview>>();
  const [done, finish] = useState<z.infer<typeof result>>();
  const { busy, error, run } = useWrite(() => {});
  return (
    <details className="teacherImport">
      <summary>{tr("Excel 批量注册教师")}</summary>
      <p>
        {tr(
          "首行填写「账号」「姓名」，每批最多 50 人，限 1 MB。请勿上传密码。选择 AI 后只发送表头，用于识别列名。",
        )}
      </p>
      {!done && !batch && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const body = new FormData(e.currentTarget);
            if (!body.get("model")) body.delete("model");
            void run(async () =>
              show(await request("/school/imports", preview, body)),
            );
          }}
        >
          <select name="model" aria-label={tr("识别方式")}>
            <option value="">{tr("按标准表头识别")}</option>
            {data
              ?.filter((x) => x.configured)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {tr("AI 识别 ·")} {x.name}
                </option>
              ))}
          </select>
          <input
            required
            type="file"
            name="file"
            accept=".xlsx"
            aria-label={tr("教师名单")}
          />
          <button disabled={busy}>{tr("预览名单")}</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {batch && !done && (
        <>
          <p>
            {batch.ai ? "AI" : tr("标准表头")}
            {tr("识别了")} {batch.items.length}{" "}
            {tr("人。确认后加入本校并开通 MSH 和 MC。预览有效期 10 分钟。")}
          </p>
          <div>
            {batch.items.map((t) => (
              <p key={t.username}>
                {t.username} · {t.name}
              </p>
            ))}
          </div>
          <button disabled={busy} onClick={() => show(undefined)}>
            {tr("重新选择")}
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              void run(async () =>
                finish(
                  await request(
                    "/school/imports/" + key(batch.id) + "/confirm",
                    result,
                    { confirm: true },
                  ),
                ),
              )
            }
          >
            {tr("确认注册")}
          </button>
        </>
      )}
      {done && (
        <>
          <p>
            {tr("已注册")} {done.items.length}{" "}
            {tr("人。初始密码仅本次显示，请妥善分发。")}
          </p>
          <div>
            {done.items.map((t) => (
              <p key={t.username}>
                {t.username}　<code>{t.password}</code>　
                {t.pending.length
                  ? tr("进入工作台时重试开通 ") + t.pending.join("、")
                  : tr("双工作台已开通")}
              </p>
            ))}
          </div>
          <button
            onClick={() => {
              show(undefined);
              finish(undefined);
            }}
          >
            {tr("清除显示并完成")}
          </button>
        </>
      )}
    </details>
  );
}

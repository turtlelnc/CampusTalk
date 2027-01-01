import { tr } from "./i18n";
import { useState } from "react";
import { z } from "zod";
import { Plus, Settings2, Radio, KeyRound } from "lucide-react";
import { key, list, request } from "./api";
import { Modal } from "./Editor";
import { Load, useData, useWrite } from "./hooks";
import { id, model } from "./protocol";
import "./providers.css";

const choice = z.object({
  provider: id,
  baseURL: z.string(),
  toolCalling: z.boolean(),
});
type Choice = z.infer<typeof choice>;
type Model = z.infer<typeof model>;
const names = () =>
  new Map([
    ["openai", "OpenAI"],
    ["deepseek", "DeepSeek"],
    ["qwen", tr("通义千问")],
    ["compatible", tr("OpenAI 兼容服务")],
  ]);
type Actions = { refresh: () => void };
function providerOptions(signal: AbortSignal) {
  return request(
    "/model-providers",
    z.object({ items: z.array(choice) }),
    undefined,
    "GET",
    signal,
  );
}
export function QuickSetup({
  close,
  refresh,
}: { close: () => void } & Actions) {
  const { data, error } = useData("quickSetup", 0, providerOptions);
  if (!data || !data.items.length)
    return (
      <Modal title={tr("添加模型提供商")} close={close}>
        <p role={error || data ? "alert" : "status"}>
          {error ??
            (data
              ? tr("网关未提供可选服务，请联系管理员。")
              : tr("正在加载提供商…"))}
        </p>
      </Modal>
    );
  return <Setup options={data.items} refresh={refresh} close={close} />;
}
function Setup({
  options,
  current,
  close,
  refresh,
}: { options: Choice[]; current?: Model; close: () => void } & Actions) {
  const [address, select] = useState(current?.baseURL ?? options[0]?.baseURL);
  const target = options.find((item) => item.baseURL === address);
  const provider = target?.provider ?? "";
  const { busy, error, run } = useWrite(refresh);
  const retain =
    current &&
    current.provider === provider &&
    current.baseURL === target?.baseURL;
  return (
    <Modal
      title={current ? tr("编辑模型") : tr("添加模型提供商")}
      close={close}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!target) return;
          const fields = new FormData(event.currentTarget);
          const apiKey = String(fields.get("apiKey") ?? "").trim();
          void run(async () => {
            await request("/models", z.object({ id }), {
              provider,
              baseURL: target.baseURL,
              model: fields.get("model"),
              apiKey: apiKey || undefined,
              toolCalling: fields.has("tools"),
              id: current?.id,
              expected_revision: current?.revision,
            });
            close();
          });
        }}
      >
        <label>
          {tr("提供商")}
          <select
            required
            value={address}
            onChange={(e) => select(e.target.value)}
          >
            {options.map((o) => (
              <option key={o.provider + o.baseURL} value={o.baseURL}>
                {o.provider === "compatible"
                  ? tr("自定义") + " · " + o.baseURL
                  : (names().get(o.provider) ?? o.provider)}
              </option>
            ))}
            {!options.some((o) => o.provider === "compatible") && (
              <option value="custom">{tr("自定义")}</option>
            )}
          </select>
        </label>
        {address === "custom" && (
          <p>{tr("请由部署管理员在 CT_MODEL_URLS 添加兼容地址。")}</p>
        )}
        {target && (
          <fieldset key={address} disabled={busy}>
            {provider === "deepseek" && (
              <a
                href="https://platform.deepseek.com/api_keys"
                target="_blank"
                rel="noreferrer"
              >
                {tr("创建 DeepSeek API Key")} ↗
              </a>
            )}
            <details>
              <summary>{tr("服务地址")}</summary>
              {target.baseURL}
            </details>
            <label>
              {tr("模型 ID")}
              <input
                name="model"
                required
                maxLength={191}
                pattern="[^\s<>]+"
                defaultValue={
                  retain
                    ? current.model
                    : ((
                        {
                          deepseek: "deepseek-v4-flash",
                          openai: "gpt-4o-mini",
                          qwen: "qwen-plus",
                        } as Record<string, string>
                      )[provider] ?? "")
                }
                placeholder={tr("填写提供商控制台中的模型 ID")}
              />
            </label>
            <label>
              API Key
              <input
                type="password"
                name="apiKey"
                maxLength={2048}
                required={!retain}
                autoComplete="new-password"
                placeholder={
                  retain ? tr("留空保留原密钥") : tr("输入提供商密钥")
                }
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                name="tools"
                defaultChecked={
                  retain
                    ? current.capabilities?.toolCalling
                    : target.toolCalling
                }
              />
              {tr("启用工具调用")}
            </label>
          </fieldset>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={close}>
            {tr("取消")}
          </button>
          <button className="primary" disabled={busy || !target}>
            {tr("保存模型")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function Row({
  item,
  edit,
  refresh,
}: { item: Model; edit: () => void } & Actions) {
  const [confirm, ask] = useState(false);
  const [sharing, share] = useState(false);
  const [tested, set] = useState(false);
  const { busy, error, run } = useWrite(refresh);
  return (
    <div className="providerRow">
      <header>
        <KeyRound />
        <div>
          <strong>
            {item.id === "school-default" ? tr("学校助手") : item.name}
          </strong>
          <small>
            {names().get(item.provider ?? item.id) ?? item.id} ·{" "}
            {item.personal ? tr("个人配置") : tr("系统配置")}
          </small>
        </div>
      </header>
      <div className="providerActions">
        {item.grant_revision !== undefined && (
          <button
            disabled={busy || (!tested && !item.shared)}
            onClick={() => share(true)}
          >
            {item.shared ? tr("停止共享") : tr("设为学校助手")}
          </button>
        )}
        {sharing && (
          <Modal
            title={item.shared ? tr("停止共享") : tr("设为学校助手")}
            close={() => share(false)}
          >
            <p>
              {item.shared
                ? tr("本校成员将无法继续使用此配置。")
                : tr("本校师生的消息和授权数据将发送给 ") +
                  item.name +
                  tr(
                    " 所在的服务，调用费用由此密钥承担。确认已取得授权并替换当前学校助手？",
                  )}
            </p>
            <footer>
              <button onClick={() => share(false)}>{tr("取消")}</button>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await request(
                      "/models/" + key(item.id) + "/share",
                      z.object({ enabled: z.boolean() }),
                      {
                        expected_revision: item.revision,
                        grant_revision: item.grant_revision,
                        enable: !item.shared,
                      },
                    );
                    share(false);
                  })
                }
              >
                {tr("确认")}
              </button>
            </footer>
            {error && <p role="alert">{error}</p>}
          </Modal>
        )}
        {tested && <span role="status">{tr("连接成功")}</span>}
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              set(false);
              await request(
                "/models/" + key(item.id) + "/test",
                z.object({ connected: z.literal(true) }),
                {},
              );
              set(true);
            })
          }
        >
          <Radio />
          {busy ? tr("请求中…") : tr("测试连接")}
        </button>
        {item.personal && (
          <>
            <button disabled={busy} onClick={edit}>
              {tr("编辑")}
            </button>
            <button
              disabled={busy}
              className="danger"
              onClick={() => ask(true)}
            >
              {tr("移除")}
            </button>
          </>
        )}
      </div>
      {error && !sharing && !confirm && <p role="alert">{error}</p>}
      {confirm && (
        <Modal title={tr("移除模型")} close={() => ask(false)}>
          <p>
            {tr("将删除「")}
            {item.name}
            {tr("」及其个人密钥。已有会话记录会保留。")}
          </p>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button onClick={() => ask(false)}>{tr("取消")}</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request(
                    "/models/" + key(item.id) + "/remove",
                    z.object({}),
                    { expected_revision: item.revision },
                  );
                  ask(false);
                })
              }
            >
              {tr("确认移除")}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
export function Providers({
  version,
  refresh,
  onChat,
}: { version: number; onChat: () => void } & Actions) {
  const [editing, edit] = useState<Model | null>();
  const { data, error } = useData(
    "providerSettings",
    version,
    async (signal) => {
      const [options, items] = await Promise.all([
        providerOptions(signal),
        list("/models", model, signal),
      ]);
      return {
        options: options.items,
        items: items.filter((m) => m.configured),
      };
    },
  );
  return (
    <Load error={error} retry={refresh}>
      {data && (
        <section className="panel providerList">
          <header>
            <h2>
              <Settings2 />
              {tr("可用模型")}
            </h2>
            <button className="primary" onClick={() => edit(null)}>
              <Plus />
              {tr("添加提供商")}
            </button>
          </header>
          {!data.items.length ? (
            <p>{tr("添加提供商和模型后，就可以在 AI 会话中发送消息。")}</p>
          ) : (
            <>
              {data.items.map((item) => (
                <Row
                  key={item.id + ":" + item.revision}
                  item={item}
                  edit={() => edit(item)}
                  refresh={refresh}
                />
              ))}
              <small>
                {tr("测试连接会向对应提供商发送一条简短请求，可能产生费用。")}
              </small>
              <footer>
                <button className="primary" onClick={onChat}>
                  {tr("开始会话")}
                </button>
              </footer>
            </>
          )}
          {editing !== undefined && (
            <Setup
              current={editing ?? undefined}
              options={data.options}
              refresh={refresh}
              close={() => edit(undefined)}
            />
          )}
        </section>
      )}
    </Load>
  );
}

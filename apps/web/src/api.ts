import { gatewayMessage, tr, locale } from "./i18n";
import { z } from "zod";
import { createParser } from "eventsource-parser";
import { id } from "./protocol";
export const mock = import.meta.env.MODE === "mock";
export const key = (v: string) => encodeURIComponent(id.parse(v));
export class GatewayError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryable = false,
  ) {
    super(message);
  }
}
const failure = z.object({
  ok: z.literal(false),
  request_id: id,
  error: z.object({ code: id, message: z.string(), retryable: z.boolean() }),
});
const root = "/api/v1";
export function describe(e: unknown) {
  if (e instanceof GatewayError) return e.message;
  if (e instanceof z.ZodError) return tr("返回数据不符合约定，无法展示。");
  return tr("连接失败，请检查网络和网关。");
}
function auth(status: number) {
  if (status === 401) window.dispatchEvent(new Event("expired"));
}
export async function request<T>(
  path: string,
  shape: z.ZodType<T>,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  signal?: AbortSignal,
  readHeaders?: (headers: Headers) => void,
) {
  const token = globalThis.document?.querySelector<HTMLMetaElement>(
    'meta[name="csrf-token"]',
  )?.content;
  const r = await fetch(root + path, {
    method,
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([
          signal,
          AbortSignal.timeout(path.startsWith("/approvals/") ? 135000 : 20000),
        ])
      : AbortSignal.timeout(path.startsWith("/approvals/") ? 135000 : 20000),
    headers:
      body === undefined
        ? {}
        : {
            ...(body instanceof FormData
              ? {}
              : { "Content-Type": "application/json" }),
            "X-Requested-With": "CampusTalk",
            "Accept-Language": locale(),
            ...(token ? { "X-CSRF-Token": token } : {}),
          },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  auth(r.status);
  const json: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    if (
      r.status === 409 &&
      ["/auth/register", "/school/teachers"].includes(path)
    )
      throw new GatewayError(422, tr("该账号已被使用，请换一个账号。"));
    if (r.status === 409) window.dispatchEvent(new Event("conflict"));
    const err = failure.safeParse(json);
    throw new GatewayError(
      r.status,
      r.status === 409
        ? tr("版本冲突，已请求最新数据。请核对后重新操作。")
        : err.success
          ? gatewayMessage(err.data.error.message)
          : tr("网关错误 ") + r.status,
      err.success && err.data.error.retryable,
    );
  }
  readHeaders?.(r.headers);
  return z
    .object({ ok: z.literal(true), request_id: id, data: shape })
    .parse(json).data as T;
}
export async function list<T>(
  path: string,
  shape: z.ZodType<T>,
  signal?: AbortSignal,
) {
  const page = z.object({
    items: z.array(shape),
    next_cursor: z.string().nullable(),
  });
  const seen = new Set<string>(),
    items: T[] = [];
  let url = path;
  while (true) {
    const data = await request(url, page, undefined, "GET", signal);
    items.push(...data.items);
    const c = data.next_cursor;
    if (c === null) return items;
    if (seen.has(c)) throw new GatewayError(500, tr("分页游标异常"));
    seen.add(c);
    url = path + "?cursor=" + encodeURIComponent(c);
  }
}
export const packet = z.object({
  task_id: id,
  seq: z.int().nonnegative(),
  timestamp: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
});
export type Packet = z.infer<typeof packet> & { event: string };
export async function stream(
  task: string,
  last: number,
  signal: AbortSignal,
  receive: (p: Packet) => void,
  kind: "tasks" | "spaces" = "tasks",
) {
  const r = await fetch(root + "/" + kind + "/" + key(task) + "/events", {
    signal,
    credentials: "same-origin",
    redirect: "error",
    headers: {
      Accept: "text/event-stream",
      ...(last >= 0 ? { "Last-Event-ID": String(last) } : {}),
    },
  });
  auth(r.status);
  if (
    !r.ok ||
    !r.body ||
    !r.headers.get("content-type")?.startsWith("text/event-stream")
  )
    throw new GatewayError(r.status, tr("事件流不可用"));
  const parser = createParser({
    onEvent(e) {
      const p = packet.parse(JSON.parse(e.data));
      if (e.event && p.task_id === task && p.seq > last) {
        receive({ ...p, event: e.event });
        last = p.seq;
      }
    },
  });
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.feed(value);
    }
  } finally {
    await reader.cancel();
  }
}

// randomUUID requires a secure context. LAN development also runs on HTTP.
export function clientId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

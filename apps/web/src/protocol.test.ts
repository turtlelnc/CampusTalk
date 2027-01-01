import { expect, test, vi, afterEach } from "vitest";
import { valid, field, id, view, schema, fact } from "./protocol";
import { registry, resolve } from "./Views";
import { list, stream } from "./api";
import { z } from "zod";
afterEach(() => vi.unstubAllGlobals());
test.each([
  ["integer", 1, 1.1],
  ["number", 0.5, "2"],
  ["boolean", false, "false"],
  ["date", "2028-02-29", "2027-02-29"],
  ["datetime", "2027-01-01T10:00:00Z", "2027-01-01"],
  ["string", "a", 42],
  ["enum", "a", "b"],
  ["reference", "student-1", false],
] as const)("field %s", (type, yes, no) => {
  const f = field.parse({
    type,
    id: "f",
    key: "k",
    label: "L",
    required: true,
    options: ["a"],
  });
  expect(valid(f, yes)).toBe(true);
  expect(valid(f, no)).toBe(false);
  expect(valid(f, null)).toBe(false);
});
test("registry checks field identity and version", () => {
  const s = schema.parse({
    id: "s",
    space_id: "p",
    version: 1,
    name: "class",
    fields: [
      {
        id: "f",
        key: "student",
        label: "学生",
        required: true,
        type: "string",
      },
    ],
  });
  const v = view.parse({
    id: "v",
    title: "班级",
    type: "table",
    space_id: "p",
    schema_id: "s",
    schema_version: 1,
    revision: 2,
    columns: [{ field_id: "f", label: "姓名" }],
    html: "<script>",
  });
  expect(resolve(v, [s])).toEqual(s.fields);
  expect(v).not.toHaveProperty("html");
  expect(resolve({ ...v, schema_version: 2 }, [s])).toBeUndefined();
  expect(resolve({ ...v, type: "toString" }, [s])).toBeUndefined();
  expect(registry.size).toBe(8);
  expect(fact.safeParse({ kind: "guess" }).success).toBe(false);
  for (const bad of ["..", ".", "__proto__", "constructor"])
    expect(id.safeParse(bad).success).toBe(false);
});
test("opaque cursors and malformed pages", async () => {
  vi.stubGlobal("navigator", { languages: ["zh-CN"] });
  const fetch = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({
        ok: true,
        request_id: "req",
        data: { items: ["x"], next_cursor: "a&b" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(list("/items", z.string())).rejects.toThrow("游标");
  expect(fetch.mock.calls[1][0]).toContain("cursor=a%26b");
});
test("split UTF-8 frames, replay and wrong task", async () => {
  const bytes = new TextEncoder().encode(
    ["a", "b", "b"]
      .map(
        (task_id) =>
          "event: message.delta\r\ndata: " +
          JSON.stringify({
            task_id,
            seq: 2,
            timestamp: new Date().toISOString(),
            payload: { delta: "中文" },
          }) +
          "\r\n\r\n",
      )
      .join(""),
  );
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
            c.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  const receive = vi.fn();
  await stream("b", 1, new AbortController().signal, receive);
  expect(receive).toHaveBeenCalledTimes(1);
  expect(receive.mock.calls[0][0].payload.delta).toBe("中文");
});

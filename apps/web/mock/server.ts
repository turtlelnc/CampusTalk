import type { Plugin } from "vite";
import {compare} from "../../../packages/contracts/src/economy-engine";
import { simulate } from "../../api/src/relay/twin-engine";
import { templates } from "../../api/src/relay/templates";
import { twinInput, twinReport } from "../../../packages/contracts/src/twin";
import type { ServerResponse } from "node:http";
import type { Task, Row, View, Field, Fact } from "../src/protocol";
import {
  demoOverview,
  verification,
  templateList,
} from "../../api/src/relay/verification";
export function mock(): Plugin {
  return {
    name: "local-test-gateway",
    apply: "serve",
    configureServer(server) {
      const spaces = [
        { id: "math", name: "数学复习跟踪" },
        { id: "physics", name: "物理实验记录" },
        { id: "class", name: "班级成长档案" },
      ];
      const sessions = [
        "分析近三周数学作业",
        "整理物理实验报告",
        "本周班级积分变化",
      ].map((title, i) => ({ id: String(i), title, revision: 1 }));
      const messages = new Map<
        string,
        { id: string; role: string; content: string; task_id?: string }[]
      >(
        sessions.map((s) => [
          s.id,
          [{ id: "m" + s.id, content: s.title, role: "user" }],
        ]),
      );
      const tasks: Task[] = [];
      const fields: Field[] = [];
      const views: View[] = [];
      const rows = new Map<string, Row[]>();
      function register(
        id: string,
        type: string,
        title: string,
        columns: [string, Field["type"]][],
        data: (string | number)[][],
        unit = "",
      ) {
        const cols = columns.map(([label, type], i) => {
          const field_id = id + i;
          fields.push({
            id: field_id,
            key: field_id,
            label,
            type,
            required: true,
          });
          return {
            field_id,
            label,
            unit: label.includes("%") ? "%" : undefined,
          };
        });
        views.push({
          id,
          type,
          title,
          columns: cols,
          unit,
          space_id: "math",
          schema_id: "study",
          schema_version: 1,
          revision: 1,
          chart_type: "line",
          actions: ["table", "form"].includes(type)
            ? [
                {
                  id: "edit",
                  label: type === "form" ? "保存" : "编辑",
                  requires_approval: false,
                },
              ]
            : [],
        });
        rows.set(
          id,
          data.map((values, i) => ({
            id: id + i,
            values: Object.fromEntries(values.map((v, j) => [id + j, v])),
            facts: [],
          })),
        );
      }
      register(
        "work",
        "metric",
        "已批改作业",
        [["数量", "integer"]],
        [[18]],
        "份",
      );
      register(
        "rate",
        "metric",
        "平均正确率",
        [["正确率", "number"]],
        [[82]],
        "%",
      );
      register(
        "topic",
        "metric",
        "跟踪知识点",
        [["数量", "integer"]],
        [[6]],
        "个",
      );
      register(
        "times",
        "metric",
        "复习次数",
        [["数量", "integer"]],
        [[12]],
        "次",
      );
      register(
        "trend",
        "chart",
        "作业正确率趋势",
        [
          ["日期", "string"],
          ["正确率", "number"],
        ],
        [
          "12/06",
          "12/09",
          "12/12",
          "12/15",
          "12/18",
          "12/21",
          "12/24",
          "12/27",
        ].map((d, i) => [d, [62, 74, 67, 79, 76, 86, 81, 92][i]]),
        "%",
      );
      register(
        "table",
        "table",
        "知识点复习跟踪",
        [
          ["知识点", "string"],
          ["错题数", "integer"],
          ["正确率 (%)", "number"],
          ["下次复习", "date"],
        ],
        [
          "二次函数",
          "相似三角形",
          "圆的性质",
          "一元二次方程",
          "概率初步",
          "反比例函数",
        ].map((d, i) => [
          d,
          [8, 6, 5, 4, 3, 2][i],
          [68, 73, 78, 84, 88, 93][i],
          "2027-01-0" + (i + 1),
        ]),
      );
      register(
        "entry",
        "form",
        "记录复习",
        [
          ["复习内容", "string"],
          ["日期", "date"],
        ],
        [],
      );
      const records = rows.get("table")!;
      fields.push({
        id: "note",
        key: "note",
        label: "学习记录",
        type: "string",
        required: true,
      });
      const notes = [
        "二次函数顶点式需巩固",
        "周五安排相似三角形复习",
        "圆的性质错题新增 2 道",
        "上次复习记录",
        "旧计划",
      ];
      notes.forEach((value, i) =>
        records[i].facts.push({
          id: "f" + i,
          subject_id: records[i].id,
          field_id: "note",
          kind: i === 0 ? "inference" : i === 1 ? "plan" : "fact",
          value,
          status: i === 4 ? "superseded" : i === 3 ? "conflicted" : "pending",
          schema_version: 1,
          revision: 1,
          dependencies: [],
          evidence: [{ source_type: "MSH 作业", source_id: "hw-" + i }],
        }),
      );
      const facts = () => records.flatMap((r) => r.facts);
      const approval = {
        approval_id: "a",
        operation: {
          tool_id: "mc.scores.commit",
          summary: "提交积分记录",
          arguments: { rule_version: 3, reason: "已复核" },
        },
        operation_hash: "test-operation",
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      };
      const history = new Map<string, string[]>(),
        clients = new Map<string, ServerResponse>();
      function emit(t: Task, event: string, payload: unknown) {
        const log = history.get(t.id)!;
        const seq = log.length + 1;
        const frame =
          "id: " +
          seq +
          "\nevent: " +
          event +
          "\ndata: " +
          JSON.stringify({
            task_id: t.id,
            seq,
            timestamp: new Date().toISOString(),
            payload,
          }) +
          "\n\n";
        log.push(frame);
        clients.get(t.id)?.write(frame);
        t.last_seq = seq;
      }
      function finish(t: Task) {
        t.status = "completed";
        const m = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "测试任务已结束。",
        };
        messages.get(t.session_id!)?.push(m);
        emit(t, "message.delta", { message_id: m.id, delta: "测试" });
        emit(t, "message.completed", { message_id: m.id, content: m.content });
        emit(t, "task.completed", { result: m.content });
        clients.get(t.id)?.end();
      }
      const trace = {
        personal: {
          enabled: false,
          memories: [],
          budget: 16,
          plugins: [],
          sources: ["https://github.com/turtlelnc/CampusTalk-Plugin"],
        },
        revision: 0,
        schoolRevision: 0,
        scopes: [],
        school: "",
        superAdmin: false,
        members: [],
        connectors: [],
        proposals: [],
      };
      server.middlewares.use("/api/v1", async (req, res) => {
        const [, group, id, sub] = req.url!.split("?")[0].split("/");
        const post = req.method === "POST";
        const page = (items: unknown[]) => ({ items, next_cursor: null });
        const send = (data: unknown = {}, code = 200) => {
          res.writeHead(code, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              request_id: "test",
              ok: code < 400,
              ...(code >= 400
                ? {
                    error: {
                      code: "ERROR",
                      message: "测试请求失败",
                      retryable: false,
                    },
                  }
                : { data }),
            }),
          );
        };
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const b = JSON.parse(raw || "{}");
        // Read-only fictional class. Use the same deterministic verifier as the API.
        // Persistence and permissions are covered against the isolated MySQL server.
        if(group==="learning"&&id==="workspace"&&!post) return send({classes:[{id:"fixture",name:"八年级二班"}],links:[],canProvision:false});
        if(group==="classes"&&id==="fixture"&&sub==="learning"){
          if(post)return send({},403);
          return send({students:[],links:[],items:[],next_cursor:null});
        }
        if (group === "classes") {
          const room = {
            id: "fixture",
            name: "八年级二班",
            timezone: "Asia/Shanghai",
            myRole: "MEMBER",
          };
          if (id===room.id && sub==="economy") {
            if (!post) return send({plans:[],opportunities:[],verified:null,estimated:null,truncated:false});
            if(req.url?.endsWith("/compare")) return send(compare(b));
            return send({},403);
          }
          if (id === room.id && sub === "twin" && post) {
            const body = twinInput.safeParse(b);
            if (!body.success) return send({}, 422);
            const {template, candidate, plan, expected_version, targetItems, replay_version} = body.data;
            const initial = templates.find((t) => t.id === template)?.defaultRule;
            if (!initial || candidate.template !== template) return send({}, 422);
            if (expected_version !== 0 || replay_version) return send({}, 409);
            return send(twinReport.parse(simulate(initial, 0, candidate, plan, targetItems)));
          }
          if (req.method !== "GET") return send({}, 403);
          if (!id) return send([room]);
          if (id !== room.id) return send({}, 404);
          if (!sub)
            return send({
              ...room,
              myMemberId: "m1",
              members: [
                { id: "m1", userId: "u", role: "MEMBER", active: true },
              ],
            });
          if (sub === "tasks" || sub === "proposals") return send([]);
          if (sub === "points")
            return send({
              persons: [],
              groups: [],
              public: 0,
              entries: [],
              appeals: [],
            });
          if (sub === "rules") {
            if (req.url?.split("?")[0].endsWith("/history")) return send({},403);
            const name = new URL(req.url!, "http://localhost").searchParams.get("template");
            const rule = templates.find((t)=>t.id===name)?.defaultRule;
            if (!rule) return send({},422);
            return send({ saved:false, rule, id:"", version:0, title:rule.title });
          }
          if (sub === "benefit")
            return send({ status: "needs_evidence", reasons: [] });
          return send({}, 404);
        }
        if (group === "relay") {
          if (id === "demo" && !post) return send(demoOverview());
          if (id === "templates" && !post)
            return send({ items: templateList() });
          if (id === "counter-examples" && !post) return send([]);
          if (id === "verify" && post) {
            try {
              return send(verification(b));
            } catch {
              return send({}, 422);
            }
          }
          return send({}, 404);
        }
        if (group === "trace") {
          if (!post) return send(trace);
          if (id === "action" && b.action.op === "preferences") {
            trace.personal = b.action.value;
            trace.revision++;
            return send(trace);
          }
          return send({}, 404);
        }
        if (group === "school")
          return send({ name: null, admin: false, canBind: false });
        if (group === "auth") return send({ id: "u", name: "林老师" });
        if (group === "models")
          return send(
            page([
              { id: "test", name: "本地测试模型", reasoning_efforts: ["low"] },
            ]),
          );
        if (group === "integrations")
          return send(
            page([
              { id: "msh", name: "MSH · 作业分析", status: "已连接" },
              { id: "mc", name: "MC · 德育量化", status: "未连接" },
            ]),
          );
        if (group === "spaces") {
          if (post) {
            const s = { id: crypto.randomUUID(), name: b.title };
            spaces.push(s);
            return send(s);
          }
          if (!id) return send(page(spaces));
          if (id !== "math") return send(page([]));
          return send(
            page(
              sub === "schemas"
                ? [
                    {
                      id: "study",
                      space_id: id,
                      name: "数学复习",
                      version: 1,
                      fields,
                    },
                  ]
                : sub === "records"
                  ? records
                  : sub === "views"
                    ? views
                    : facts().filter((f) => f.status === "pending"),
            ),
          );
        }
        if (group === "views") {
          const v = views.find((x) => x.id === id)!;
          if (!sub) return send(v);
          if (!post) return send(page(rows.get(id)!));
          if (v.revision !== b.expected_revision) return send({}, 409);
          const data = rows.get(id)!;
          const row = data.find((r) => r.id === b.record_id);
          if (row) Object.assign(row.values, b.arguments);
          else
            data.push({
              id: crypto.randomUUID(),
              values: b.arguments,
              facts: [],
            });
          v.revision++;
          return send();
        }
        if (group === "facts") {
          const f = facts().find((f) => f.id === id)!;
          if (b.expected_revision !== f.revision) return send({}, 409);
          if (b.decision === "correct") {
            const old: Fact = {
              ...f,
              id: crypto.randomUUID(),
              status: "superseded",
            };
            records.find((r) => r.id === f.subject_id)!.facts.push(old);
            f.value = b.value;
          }
          f.status = b.decision === "reject" ? "superseded" : "confirmed";
          f.revision++;
          return send();
        }
        if (group === "sessions") {
          if (!id) {
            if (!post) return send(page(sessions));
            const s = { id: crypto.randomUUID(), title: b.title, revision: 1 };
            sessions.unshift(s);
            messages.set(s.id, []);
            return send(s);
          }
          if (!sub) {
            const i = sessions.findIndex((s) => s.id === id);
            if (req.method === "DELETE") sessions.splice(i, 1);
            else sessions[i].title = b.title;
            return send();
          }
          if (!post) return send(page(messages.get(id)!));
          const taskId = crypto.randomUUID();
          messages.get(id)!.push({
            task_id: taskId,
            id: b.client_message_id,
            role: "user",
            content: b.content,
          });
          const t: Task = {
            summary: b.content,
            id: taskId,
            session_id: id,
            status: "running",
          };
          tasks.unshift(t);
          history.set(t.id, []);
          emit(t, "task.status", { status: "running" });
          emit(t, "tool.started", {
            call_id: "call",
            tool_id: "msh.analytics.query",
          });
          emit(t, "tool.completed", { call_id: "call", result: "查询结束" });
          if (b.content.includes("审批")) {
            t.status = "waiting_approval";
            emit(t, "approval.required", approval);
          } else if (b.content.includes("补充")) {
            t.status = "waiting_input";
            t.clarification = {
              clarification_id: "q",
              question: "需要查询哪个班级？",
            };
            emit(t, "clarification.required", t.clarification);
          } else {
            if (b.content.includes("创建空间")) {
              spaces.push({
                id: t.id,
                name: b.content.replace("创建空间", "").trim() || "新空间",
              });
              emit(t, "schema.updated", {
                space_id: t.id,
                schema_id: "test",
                version: 1,
              });
            }
            finish(t);
          }
          return send(
            {
              message_id: b.client_message_id,
              task_id: t.id,
              status: "queued",
            },
            202,
          );
        }
        if (group === "tasks") {
          if (!id) return send(page(tasks));
          const t = tasks.find((t) => t.id === id)!;
          if (sub === "approvals") return send(page([approval]));
          if (sub === "cancel") {
            t.status = "cancelled";
            emit(t, "task.cancelled", { reason: "用户停止" });
            return send();
          }
          if (sub === "events") {
            res.writeHead(200, { "Content-Type": "text/event-stream" });
            res.flushHeaders();
            clients.set(id, res);
            for (const frame of history
              .get(id)!
              .slice(Number(req.headers["last-event-id"] ?? 0)))
              res.write(frame);
            if (t.status === "completed") res.end();
            return;
          }
          return send(t);
        }
        if (group === "approvals" || group === "clarifications") {
          const t = tasks.find(
            (t) =>
              t.status ===
              (group === "approvals" ? "waiting_approval" : "waiting_input"),
          )!;
          if (
            group === "approvals" &&
            b.operation_hash !== approval.operation_hash
          )
            return send({}, 409);
          finish(t);
          return send();
        }
        send({}, 404);
      });
    },
  };
}

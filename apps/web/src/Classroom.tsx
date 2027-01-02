import { useState } from "react";
import { z } from "zod";
import { tr } from "./i18n";
import { request, key } from "./api";
import { useWrite } from "./hooks";
import { Modal } from "./Editor";
import { Plus, Settings2 } from "lucide-react";
export const classSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  grade: z.string().nullable().optional(),
  timezone: z.string().optional(),
  myRole: z.string(),
});
export type ClassInfo = z.infer<typeof classSchema>;

const memberSchema = z.looseObject({
  id: z.string(),
  userId: z.string(),
  role: z.string(),
  label: z.string().nullable().optional(),
  active: z.boolean(),
  untilAt: z.string().nullable().optional(),
});
export const detailSchema = z.looseObject({
  timezone: z.string().optional(),
  grade: z.string().nullable().optional(),
  myMemberId: z.string().optional(),
  id: z.string(),
  name: z.string(),
  members: z.array(memberSchema),
});
export type Detail = z.infer<typeof detailSchema>;

export function roleLabel(r: string) {
  switch (r) {
    case "HOMEROOM":
      return tr("班主任");
    case "SUBJECT_TEACHER":
      return tr("任课教师");
    case "REP":
      return tr("课代表");
    case "MONITOR":
      return tr("值日班长");
    case "MEMBER":
      return tr("学生");
    default:
      return r;
  }
}

export function memberName(detail: Detail, id?: string | null) {
  if (!id) return tr("未分派");
  const m = detail.members.find((x) => x.id === id);
  return (
    m?.label ||
    (id === detail.myMemberId
      ? tr("我")
      : m
        ? roleLabel(m.role) + " · " + (detail.members.indexOf(m) + 1)
        : tr("未命名成员"))
  );
}

const roles = [
  "MEMBER",
  "REP",
  "MONITOR",
  "SUBJECT_TEACHER",
  "HOMEROOM",
] as const;
type Member = Detail["members"][number];
export function available(m: Member) {
  return m.active && (!m.untilAt || Date.parse(m.untilAt) > Date.now());
}
export function validZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
function RoleSelect({ initial = "MEMBER" }: { initial?: string }) {
  return (
    <label>
      {tr("成员角色")}
      <select name="role" defaultValue={initial}>
        {roles.map((r) => (
          <option key={r} value={r}>
            {roleLabel(r)}
          </option>
        ))}
      </select>
    </label>
  );
}
type Props = {
  detail?: Detail;
  refresh: () => void;
  select: (id: string) => void;
  edit: boolean;
};
const objectId = z.looseObject({ id: z.string() });
function ClassForm({
  room,
  refresh,
  select,
  close,
}: {
  room?: Detail;
  refresh: Props["refresh"];
  select: Props["select"];
  close: () => void;
}) {
  const { run, busy, error } = useWrite(refresh);
  const [zone, setZone] = useState(room?.timezone ?? "Asia/Shanghai");
  const valid = validZone(zone);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.currentTarget));
        void run(async () => {
          const item = await request(
            room ? "/classes/" + key(room.id) : "/classes",
            objectId,
            body,
            room ? "PATCH" : "POST",
          );
          select(item.id);
          close();
        });
      }}
    >
      <label>
        {tr("班级名称")}
        <input
          name="name"
          defaultValue={room?.name}
          required
          maxLength={80}
          pattern="[^<>]*[^<>\s][^<>]*"
          placeholder={tr("例如：八年级二班")}
        />
      </label>
      <label>
        {tr("年级")}
        <input name="grade" defaultValue={room?.grade ?? ""} maxLength={40} />
      </label>
      <label>
        {tr("学校时区")}
        <input
          name="timezone"
          required
          maxLength={64}
          value={zone}
          onChange={(e) => setZone(e.target.value)}
          list="class-zones"
          aria-invalid={!valid}
        />
        <datalist id="class-zones">
          {[
            "Asia/Shanghai",
            "Asia/Hong_Kong",
            "Asia/Taipei",
            "Asia/Singapore",
            "Europe/London",
            "America/New_York",
            "UTC",
          ].map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </label>
      {!valid && <p role="alert">{tr("请输入有效的时区")}</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy || !valid} className="primary">
          {room ? tr("保存") : tr("创建班级")}
        </button>
      </footer>
    </form>
  );
}
function MemberForm({
  room,
  member,
  refresh,
}: {
  room: Detail;
  member?: Member;
  refresh: () => void;
}) {
  const [status, setStatus] = useState("");
  const { run, busy, error } = useWrite(refresh);
  const expired = member?.untilAt && Date.parse(member.untilAt) <= Date.now();
  return (
    <form
      className="memberForm"
      onChange={() => setStatus("")}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const label = String(data.get("label") ?? "").trim();
        const path = "/classes/" + key(room.id) + "/members";
        const body = {
          role: data.get("role"),
          ...(label ? { label } : {}),
          ...(member
            ? { active: data.has("active") }
            : { username: data.get("username") }),
        };
        void run(async () => {
          await request(
            member ? path + "/" + key(member.id) : path,
            objectId,
            body,
            member ? "PATCH" : "POST",
          );
          if (!member) form.reset();
          setStatus(member ? tr("已保存") : tr("成员已添加"));
        });
      }}
    >
      {!member && (
        <label>
          {tr("校园账号")}
          <input
            name="username"
            maxLength={100}
            pattern="[a-zA-Z0-9_\-]{1,100}"
            required
            autoComplete="off"
          />
        </label>
      )}
      <label>
        {tr("成员称呼")}
        <input
          name="label"
          maxLength={120}
          pattern="[^<>]*[^<>\s][^<>]*"
          defaultValue={member?.label ?? ""}
        />
      </label>
      <RoleSelect initial={member?.role} />
      {member && (
        <label className="check">
          <input
            name="active"
            type="checkbox"
            defaultChecked={member.active}
            disabled={!!expired}
          />
          {expired ? tr("已过期") : tr("启用成员")}
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <span role="status">{status}</span>
        <button className="primary" disabled={busy || !!expired}>
          {member ? tr("保存") : tr("添加成员")}
        </button>
      </footer>
    </form>
  );
}
function MemberRow({
  room,
  member,
  refresh,
}: {
  room: Detail;
  member: Member;
  refresh: () => void;
}) {
  const [open, toggle] = useState(false);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        {memberName(room, member.id)} · {roleLabel(member.role)}{" "}
        {!available(member) && (member.active ? tr("已过期") : tr("已停用"))}
      </summary>
      {open && <MemberForm room={room} member={member} refresh={refresh} />}
    </details>
  );
}
function Members({ room, refresh }: { room: Detail; refresh: () => void }) {
  return (
    <div className="roster">
      <details>
        <summary>{tr("添加成员")}</summary>
        <MemberForm room={room} refresh={refresh} />
      </details>
      {room.members.map((m) =>
        m.id === room.myMemberId ? (
          <p key={m.id}>
            {memberName(room, m.id)} · {roleLabel(m.role)}
          </p>
        ) : (
          <MemberRow key={m.id} room={room} member={m} refresh={refresh} />
        ),
      )}
    </div>
  );
}
export function ClassTools({ detail, edit, refresh, select }: Props) {
  const [dialog, setDialog] = useState<"创建班级" | "班级设置" | "班级成员">();
  const close = () => setDialog(undefined);
  return (
    <div className="relayActions classTools">
      {edit && detail && (
        <>
          <button onClick={() => setDialog("班级成员")} className="outlined">
            {tr("班级成员")}
          </button>
          <button
            onClick={() => setDialog("班级设置")}
            aria-label={tr("班级设置")}
          >
            <Settings2 />
          </button>
        </>
      )}
      <button
        className={detail ? "outlined" : "primary"}
        onClick={() => setDialog("创建班级")}
      >
        <Plus />
        {tr("创建班级")}
      </button>
      {dialog && (dialog === "创建班级" || (edit && detail)) && (
        <Modal title={tr(dialog)} close={close}>
          {dialog === "班级成员" && detail ? (
            <Members room={detail} refresh={refresh} />
          ) : (
            <ClassForm
              room={dialog === "班级设置" ? detail : undefined}
              refresh={refresh}
              select={select}
              close={close}
            />
          )}
        </Modal>
      )}
    </div>
  );
}

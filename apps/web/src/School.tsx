import { Language } from "./Language";
import { tr, locale } from "./i18n";
import { useEffect, useState } from "react";
import {
  BookOpen,
  School,
  GraduationCap,
  KeyRound,
  Copy,
  Check,
} from "lucide-react";
import { z } from "zod";
import { request, GatewayError } from "./api";
import { useData, useWrite, Load } from "./hooks";
import { named } from "./protocol";
import { TeacherImport } from "./TeacherImport";
type Mode = "login" | "school" | "teacher";
export function Login({ refresh }: { refresh: () => void }) {
  const [mode, change] = useState<Mode>("login");
  return (
    <div className="access">
      <div className="blueprint">
        <div className="wordmark">
          <BookOpen /> CampusTalk
        </div>
        <div className="pitch">
          <h1>
            {tr("从课堂记录，")}
            <br />
            {tr("到下一次教学安排。")}
          </h1>
        </div>
        <div className="campusLinks">
          <button onClick={() => change("school")}>
            <School />
            {tr("注册学校")}
          </button>
          <button onClick={() => change("teacher")}>
            <GraduationCap />
            {tr("校园集成")}
          </button>
        </div>
      </div>
      <div className="accessBody">
        <Language />
        <Credentials key={mode} mode={mode} change={change} refresh={refresh} />
      </div>
    </div>
  );
}
function Credentials({
  mode,
  change,
  refresh,
}: {
  mode: Mode;
  change: (mode: Mode) => void;
  refresh: () => void;
}) {
  const login = mode === "login",
    school = mode === "school";
  const { busy, error, run } = useWrite(refresh);
  return (
    <form
      className="credentials"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        void run(async () => {
          try {
            await request(
              login ? "/auth/login" : "/auth/register",
              named,
              login ? fields : { ...fields, kind: mode },
            );
            if (school) sessionStorage.setItem("openCampus", "1");
          } catch (e) {
            if (e instanceof GatewayError && e.status === 409)
              throw new GatewayError(
                422,
                tr("账号已被使用，请换一个账号或登录。"),
              );
            if (e instanceof GatewayError && e.status === 401)
              throw new GatewayError(401, tr("账号或密码错误"));
            throw e;
          }
        });
      }}
    >
      {mode === "teacher" && <strong>{tr("校园集成")}</strong>}
      <h1>
        {login
          ? tr("登录工作空间")
          : school
            ? tr("注册学校")
            : tr("注册教师账号")}
      </h1>
      <p>
        {login
          ? ""
          : school
            ? tr("创建学校超级管理员账号，登录后可生成教师邀请码。")
            : tr("注册后，在校园集成中输入学校管理员提供的邀请码。")}
      </p>
      {school && (
        <label>
          {tr("学校名称")}
          <input
            name="schoolName"
            maxLength={120}
            required
            pattern="[^<>]*[^<>\s][^<>]*"
            placeholder={tr("学校全称")}
          />
        </label>
      )}
      <label>
        {school ? tr("超级管理员账号") : tr("校园账号")}
        <input
          required
          name="username"
          autoComplete="username"
          pattern="[a-zA-Z0-9_\-]{1,100}"
          title={tr("使用字母、数字、下划线或短横线")}
          placeholder={tr("字母、数字、下划线或短横线")}
        />
      </label>
      <label>
        {tr("密码")}
        <input
          required
          name="password"
          type="password"
          minLength={login ? 1 : 12}
          maxLength={256}
          autoComplete={login ? "current-password" : "new-password"}
          placeholder={login ? tr("输入密码") : tr("至少 12 个字符")}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {login ? tr("登录") : school ? tr("创建学校") : tr("注册教师账号")}
      </button>
      <footer>
        {login ? (
          <>
            <button type="button" onClick={() => change("school")}>
              {tr("注册学校")}
            </button>
            <button type="button" onClick={() => change("teacher")}>
              {tr("教师注册")}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => change("login")}>
            {tr("返回登录")}
          </button>
        )}
      </footer>
    </form>
  );
}
const membership = z.object({
  name: z.string().nullable(),
  admin: z.boolean(),
  canBind: z.boolean(),
});
async function readSchool(signal?: AbortSignal) {
  let expires: string | null = null;
  const school = await request(
    "/school",
    membership,
    undefined,
    "GET",
    signal,
    (headers) => {
      expires = headers.get("X-Invite-Expires");
    },
  );
  return { ...school, expires: expires as string | null };
}
const invitation = z.object({ code: z.string(), expiresAt: z.string() });
export function SchoolPanel({
  version,
  refresh,
}: {
  version: number;
  refresh: () => void;
}) {
  const [check, recheck] = useState(0);

  const [code, enter] = useState("");
  const [attempted, submit] = useState(false);
  const invalid = !/^[0-9a-f]{16}$/i.test(code);
  const [invite, setInvite] = useState<z.infer<typeof invitation>>();
  const { data, error } = useData(
    "school:" + (invite?.expiresAt ?? ""),
    version + check,
    readSchool,
  );
  const active =
    invite &&
    invite.expiresAt === data?.expires &&
    Date.parse(invite.expiresAt) > Date.now();
  useEffect(() => {
    if (!active || !invite) return;
    const sync = () => recheck((n) => n + 1);
    const poll = window.setInterval(sync, 15000);
    const timeout = window.setTimeout(
      sync,
      Math.max(0, Date.parse(invite.expiresAt) - Date.now()),
    );
    window.addEventListener("focus", sync);
    return () => {
      clearInterval(poll);
      clearTimeout(timeout);
      window.removeEventListener("focus", sync);
    };
  }, [active, invite]);
  const [copy, setCopy] = useState("");
  const { busy, error: failure, run } = useWrite(refresh);
  return (
    <Load error={error} retry={refresh}>
      {data && (
        <section className="panel schoolPanel">
          <h2>
            <School />
            {data.name ?? (data.canBind ? tr("绑定学校") : tr("学校信息"))}
          </h2>
          {data.admin && (
            <>
              <TeacherRegistration />
              <TeacherImport />
            </>
          )}
          {data.admin && (
            <>
              <p>
                {tr(
                  "将邀请码交给一名教师。有效期 24 小时，重新生成会使旧码失效。",
                )}
              </p>
              {invite && !busy && !active && (
                <p role="status">
                  {Date.parse(invite.expiresAt) <= Date.now()
                    ? tr("邀请码已过期")
                    : data.expires === "inactive"
                      ? tr("邀请码已使用")
                      : data.expires
                        ? tr("邀请码已被替换")
                        : tr("无法验证邀请码，请刷新重试")}
                </p>
              )}
              {invite && active && (
                <>
                  <div className="invite">
                    <code>{invite.code}</code>
                    <button
                      aria-label={tr("复制邀请码")}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const latest = await readSchool();
                          if (
                            latest.expires !== invite.expiresAt ||
                            Date.parse(invite.expiresAt) <= Date.now()
                          ) {
                            setCopy("");
                            return;
                          }
                          try {
                            await navigator.clipboard.writeText(invite.code);
                            setCopy(tr("已复制"));
                          } catch {
                            setCopy(tr("请手动复制"));
                          }
                        })
                      }
                    >
                      {copy === tr("已复制") ? <Check /> : <Copy />}
                      {copy}
                    </button>
                  </div>
                  <p>
                    {tr("有效至")}{" "}
                    {new Date(invite.expiresAt).toLocaleString(locale())}
                  </p>
                </>
              )}
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    setInvite(await request("/school/invite", invitation, {}));
                    setCopy("");
                  })
                }
              >
                <KeyRound />
                {invite ? tr("重新生成邀请码") : tr("生成邀请码")}
              </button>
              <p>{tr("教师也可以从登录页进入「校园集成」自行注册。")}</p>
            </>
          )}
          {data.canBind ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(true);
                if (invalid) return;
                void run(async () => {
                  await request(
                    "/school/bind",
                    z.object({ name: z.string() }),
                    { code },
                  );
                });
              }}
            >
              <label>
                {tr("学校邀请码")}
                <input
                  name="code"
                  aria-required="true"
                  aria-describedby="inviteHelp"
                  aria-invalid={attempted && invalid}
                  value={code}
                  onChange={(e) => enter(e.target.value.trim().toUpperCase())}
                  placeholder={tr("粘贴学校邀请码")}
                />
              </label>
              <small id="inviteHelp">
                {tr("请输入学校管理员提供的 16 位邀请码，仅限数字和字母 A–F。")}
              </small>
              {attempted && invalid && (
                <p role="alert">
                  {tr("邀请码格式不正确，请检查字符和位数（当前")} {code.length}{" "}
                  {tr("位）。")}
                </p>
              )}
              <button className="primary" disabled={busy}>
                {tr("绑定学校")}
              </button>
            </form>
          ) : (
            !data.admin && (
              <p>
                {data.name
                  ? tr("已绑定学校")
                  : tr("请联系学校管理员核对现有校园授权。")}
              </p>
            )
          )}
          {failure && <p role="alert">{failure}</p>}
        </section>
      )}
    </Load>
  );
}

function TeacherRegistration() {
  const [created, setCreated] = useState("");
  const { busy, error, run } = useWrite(() => {});
  return (
    <details className="teacherForm">
      <summary>{tr("注册教师账号")}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = Object.fromEntries(new FormData(form));
          setCreated("");
          void run(async () => {
            const user = await request(
              "/school/teachers",
              z.object({ username: z.string() }),
              fields,
            );
            form.reset();
            setCreated(user.username);
          });
        }}
      >
        <label>
          {tr("教师账号")}
          <input
            name="username"
            autoComplete="off"
            required
            pattern="[a-zA-Z0-9_\-]{1,100}"
            placeholder={tr("字母、数字、下划线或短横线")}
          />
        </label>
        <label>
          {tr("密码")}
          <input
            type="password"
            autoComplete="new-password"
            name="password"
            required
            minLength={12}
            maxLength={256}
            placeholder={tr("至少 12 个字符")}
          />
        </label>
        <button disabled={busy} className="primary">
          {tr("创建教师账号")}
        </button>
        {error && <p role="alert">{error}</p>}
        {created && (
          <p role="status">
            {tr("已创建")} {created}
            {tr("。已绑定本校，请使用校园账号进入工作台。")}
          </p>
        )}
      </form>
    </details>
  );
}

import { ExternalLink } from "lucide-react";
export function Workbench({ msh }: { msh: boolean }) {
  const raw = msh ? import.meta.env.VITE_MSH_URL : import.meta.env.VITE_MC_URL;
  const name = msh ? "MES-Homework" : "MES-MoralScore";
  let url = "";
  try {
    const u = new URL(raw);
    if (
      !u.username &&
      !u.password &&
      (u.protocol === "https:" ||
        (import.meta.env.DEV &&
          ["localhost", "127.0.0.1"].includes(u.hostname) &&
          u.protocol === "http:"))
    )
      url = u.href;
  } catch {
    url = "";
  }
  return (
    <section className="panel workbench">
      <header>
        <strong>{name}</strong>
        {url && (
          <a href={url} target="_blank" rel="noreferrer">
            在新窗口打开 <ExternalLink size={15} />
          </a>
        )}
      </header>
      {url && !msh ? (
        <p>德育工作台需要在独立窗口中使用，请点击右上角的「在新窗口打开」。</p>
      ) : url ? (
        <iframe
          key={url}
          title={name}
          src={url}
          referrerPolicy="no-referrer"
          allow="camera 'none'; microphone 'none'"
        />
      ) : (
        <p>尚未配置工作台地址，请联系学校管理员。</p>
      )}
    </section>
  );
}

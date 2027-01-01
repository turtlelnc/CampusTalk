import { tr } from "./i18n";
import { useState } from "react";
import { z } from "zod";
import { request } from "./api";
import { Load, useData } from "./hooks";
export function Workbench({ msh }: { msh: boolean }) {
  const system = msh ? "MSH" : "MC",
    name = msh ? "MES-Homework" : "MES-MoralScore";
  const [version, retry] = useState(0);
  const { data, error } = useData(system, version, (signal) =>
    request(
      "/workbenches/" + system,
      z.object({
        url: z.url().refine((raw) => {
          const u = new URL(raw);
          return (
            (location.protocol === "https:" &&
              location.hostname === "campustalk.cc.cd" &&
              raw === location.origin + "/_open/" + system) ||
            (u.origin === raw &&
              u.hostname === location.hostname &&
              u.protocol === location.protocol &&
              u.origin !== location.origin)
          );
        }),
      }),
      {},
      "POST",
      signal,
    ),
  );
  return (
    <section className="panel workbench">
      <header>
        <strong>{name}</strong>
        {data && (
          <a href={data.url} target="_blank" rel="noreferrer">
            {tr("在新窗口打开 ↗")}
          </a>
        )}
      </header>
      <Load
        error={
          error
            ? tr("暂时无法打开，请联系学校管理员核对服务和账号授权。")
            : undefined
        }
        retry={() => retry(version + 1)}
      >
        {data ? (
          <iframe
            key={system}
            title={name}
            src={data.url}
            referrerPolicy="no-referrer"
            allow="camera 'none'; microphone 'none'"
          />
        ) : (
          <p>{tr("正在验证校园账号…")}</p>
        )}
      </Load>
    </section>
  );
}

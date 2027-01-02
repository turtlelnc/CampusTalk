import { useState } from "react";
import { ruleHistory, twinReport, type RuleHistory } from "../../../packages/contracts/src/twin";
import type { Rule } from "../../../packages/contracts/src";
import { gatewayMessage, locale, tr } from "./i18n";
import { request, key } from "./api";
import { Modal } from "./Editor";
import { Load, useData, useWrite } from "./hooks";
import { useCreation, scanTargets } from "./relay-data";
import { RuleFindings } from "./TwinResults";
import { initialPlan } from "./TwinEditor";

type Version = RuleHistory["items"][number];

function Compare({row}: {row: Version}) {
  const changes = row.diff;
  return <>
    <p>{tr("人工时间")} {changes.minutesBefore} → {changes.minutesAfter} {tr("人分钟")}</p>
    {changes.removed.length>0 && <p>{tr("删除步骤")} · {changes.removed.join(", ")}</p>}
    {changes.added.length>0 && <p>{tr("新增步骤")} · {changes.added.join(", ")}</p>}
    {changes.changed.length>0 && <p>{tr("修改步骤")} · {changes.changed.join(", ")}</p>}
    {changes.addedDependencies.length>0 && <p>{tr("新增依赖")} · {changes.addedDependencies.map(e=>e.join(" → ")).join(", ")}</p>}
    {changes.removedDependencies.length>0 && <p>{tr("移除依赖")} · {changes.removedDependencies.map(e=>e.join(" → ")).join(", ")}</p>}
    {(changes.policyChanged||changes.checksChanged) && <p>{tr("核验条件已变化")}</p>}
    {row.reason && <p>{tr("回滚原因")} · {row.reason}</p>}
  </>;
}

function Restore({path,active,row,close,done,refresh}:{
  path:string;active:number;row:Version;close:()=>void;done:()=>void;refresh:()=>void;
}) {
  const [reason,setReason] = useState("");
  const [confirmed,setConfirmed] = useState(false);
  const [retry,setRetry] = useState(0);
  const {run,error,busy} = useWrite(refresh);
  const create = useCreation();
  const preview = useData(path+":"+active+":"+row.version,retry,(signal)=>request(
    path+"/twin",twinReport,{
      template:row.rule.template,expected_version:active,candidate:row.rule,plan:initialPlan(row.rule),targetItems:scanTargets(row.rule),
    },"POST",signal,
  ));
  return <Modal title={tr("确认回滚")} close={()=>{if(!busy) close();}}>
    <form className="twinRestore" onSubmit={e=>{
      e.preventDefault();
      if (!preview.data || !confirmed || !reason.trim()) return;
      void run(async()=>{
        await create(path+"/rules/rollback", {
          template:row.rule.template,expected_version:active,target_version:row.version,reason:reason.trim(),
        });
        done();
      });
    }}>
      <strong>v{active} → v{row.version} · {gatewayMessage(row.rule.title)}</strong>
      <Compare row={row}/>
      <Load error={preview.error} retry={()=>setRetry(n=>n+1)}>
        {preview.data && <div className="relayNote">
          <p>{tr("误放")} {preview.data.after.review.verification.misplace} · {tr("误拒")} {preview.data.after.review.verification.misreject} · {tr("需补证")} {preview.data.after.review.verification.needs_evidence}</p>
          <RuleFindings review={preview.data.after.review}/>
        </div>}
      </Load>
      <p>{tr("确认后将立即创建生效版本，保留历史、试行和积分流水。")}</p>
      <label>{tr("回滚原因")}
        <input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/>
      </label>
      <label className="check"><input type="checkbox" required checked={confirmed} disabled={busy}
        onChange={e=>setConfirmed(e.target.checked)}/>{tr("已核对版本、反例和风险")}</label>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className="outlined" type="button" onClick={close} disabled={busy}>{tr("取消")}</button>
        <button className="primary" disabled={!preview.data||busy||!confirmed||!reason.trim()}>{tr("确认回滚")}</button>
      </footer>
    </form>
  </Modal>;
}

export function GovernanceHistory({classId,template,version,active,refresh,load,restored}:{
  classId:string;template:string;version:number;active:number;refresh:()=>void;
  load:(rule:Rule)=>void;restored:()=>void;
}) {
  const path = "/classes/"+key(classId);
  const [before,setBefore] = useState<number|null>(null);
  const [target,setTarget] = useState<Version>();
  const url = path+"/rules/history?template="+key(template)+(before?"&before="+before:"");
  const {data,error} = useData(url, version, signal=>request(url,ruleHistory,undefined,"GET",signal));
  return <details className="twinHistory">
    <summary>{tr("版本历史与回滚")}</summary>
    <p className="relayMeta">{tr("各版本均与当前流程比较。草稿可载入编辑，无法直接回滚。")}</p>
    <Load error={error} retry={refresh}>
      {data && (data.activeVersion!==active ? <button className="outlined" onClick={refresh}>{tr("刷新版本")}</button> :
        <>
          {[...data.items,data.initial].map(row=><article key={row.version}>
            <div className="twinLine">
              <strong>v{row.version} · {gatewayMessage(row.rule.title)}</strong>
              <span className="relayMeta">
                {row.version===active ? tr("当前生效") : row.status==="draft" ? tr("草稿") : row.version===0 ? tr("模板默认") : tr("已替代")}
                {row.restoredFrom!==undefined && " · "+tr("回滚自")+" v"+row.restoredFrom}
                {row.proposalId && " · "+tr("已采纳")}
                {row.createdAt && " · "+new Date(row.createdAt).toLocaleString(locale())}
              </span>
            </div>
            <Compare row={row}/>
            {row.version!==active && <div className="relayActions">
              <button className="inline" onClick={()=>load(row.rule)}>{tr("载入实验")} v{row.version}</button>
              {row.status!=="draft" && row.version<active &&
                <button className="outlined" onClick={()=>setTarget(row)}>{tr("回滚至")} v{row.version}</button>}
            </div>}
          </article>)}
          {data.nextBefore && <button className="outlined" onClick={()=>setBefore(data.nextBefore)}>{tr("更早版本")}</button>}
          {before && <button className="inline" onClick={()=>setBefore(null)}>{tr("最新版本")}</button>}
        </>)}
    </Load>
    {target && <Restore path={path} row={target} active={active} close={()=>setTarget(undefined)}
      refresh={refresh} done={()=>{setTarget(undefined);restored();}}/>}
  </details>;
}

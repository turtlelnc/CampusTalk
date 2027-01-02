import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ruleSchema, type Rule } from "../../../packages/contracts/src";
import { twinInput, twinReport, type TwinReport } from "../../../packages/contracts/src/twin";
import { gatewayMessage, tr } from "./i18n";
import { key, mock, request } from "./api";
import { useData, useWrite, Load } from "./hooks";
import { isTeacher, scanTargets, useCreation, type TabProps } from "./relay-data";
import { initialPlan, PlanEditor, RuleEditor } from "./TwinEditor";
import { TwinResults } from "./TwinResults";
import { GovernanceHistory } from "./GovernanceHistory";
import "./twin.css";

const templateList = z.object({items:z.array(z.object({
  id:z.string(),title:z.string(),roles:z.array(z.string()),
}))});
const baseline = z.object({version:z.int(),rule:ruleSchema});
type Props = TabProps & { proposals:()=>void };

function Workspace({classId,role,version,refresh,proposals,active,roles,restored}:Props & {
  active:z.infer<typeof baseline>;roles:string[];restored:()=>void;
}) {
  const [rule,setRule] = useState(active.rule);
  const [plan,setPlan] = useState(()=>initialPlan(active.rule));
  const [report,setReport] = useState<TwinReport>();
  const [note,setNote] = useState("");
  const resultRef = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLInputElement>(null);
  const simulation = useWrite(()=>{});
  const write = useWrite(refresh);
  const create = useCreation();
  const teacher = isTeacher(role);
  const path = "/classes/"+key(classId);
  const template = active.rule.template;
  const busy = simulation.busy || write.busy;
  const changed = JSON.stringify(rule)!==JSON.stringify(active.rule);
  useEffect(() => {
    if (report) resultRef.current?.focus();
  }, [report]);
  const input = { template, expected_version:active.version, candidate:rule, plan, targetItems:scanTargets(active.rule) };
  const allRoles = [...new Set([...roles,...active.rule.steps.map(s=>s.role),...rule.steps.map(s=>s.role),...plan.members.map(m=>m.role)])];
  function clear() {
    setReport(undefined);
    setNote("");
    simulation.clearError();
    write.clearError();
  }
  function load(rule:Rule) {
    clear();
    setRule(rule);
    editor.current?.focus();
  }
  const run = () => simulation.run(async()=>{
    if (busy || !rule.title.trim()) return;
    clear();
    if(!twinInput.safeParse(input).success) {
      setNote(tr("请检查名称、成员、时间和依赖。"));
      return;
    }
    const data = await request(path+"/twin",twinReport,input);
    setReport(data);
  });
  return <>
    <form onSubmit={e=>{e.preventDefault();void run();}}>
      <fieldset aria-busy={busy} className="twinSetup">
        <legend className="visuallyHidden">{tr("实验设置")}</legend>
        <input ref={editor} readOnly className="visuallyHidden" tabIndex={-1} aria-label={tr("候选规则已载入")} value={"v"+active.version}/>
        <div className="twinLine">
          <h3>{tr("当前生效")} · v{active.version}</h3>
          <button type="button" className="inline" aria-disabled={busy} onClick={()=>{if(busy)return;load(active.rule);setPlan(initialPlan(active.rule));}}>{tr("重置实验")}</button>
        </div>
        <RuleEditor rule={rule} roles={allRoles} change={r=>{if(busy)return;clear();setRule(r);}}/>
        <PlanEditor plan={plan} roles={allRoles} change={p=>{if(busy)return;clear();setPlan(p);}}/>
        <div className="relayActions">
          <button className="primary" aria-disabled={busy||!rule.title.trim()}>{simulation.busy ? tr("正在核验…") : tr("运行模拟")}</button>
          {teacher && !mock && <button type="button" className="outlined" aria-disabled={busy||!changed||!rule.title.trim()}
            onClick={()=>write.run(async()=>{
              if (busy || !changed || !rule.title.trim()) return;
              await create(path+"/rules",{template,rule,status:"draft",expected_version:active.version});
              setNote(tr("规则草稿已保存，当前版本未改变。"));
            })}>{tr("保存规则草稿")}</button>}
        </div>
      </fieldset>
    </form>
    {note && <p role="status">{note}</p>}
    {(simulation.error||write.error) && <p role="alert">{simulation.error||write.error} <button className="inline" onClick={refresh}>{tr("刷新版本")}</button></p>}
    {report && <div ref={resultRef} tabIndex={-1} role="region" aria-label={tr("模拟结果")}>
      <TwinResults report={report}/>
      {!mock && <div className="relayActions twinSubmit">
        <button className="primary"
          aria-disabled={busy||!changed||!!report.after.review.issues.length||report.netMinutes===null}
          onClick={()=>write.run(async()=>{
            if (busy || !changed || report.after.review.issues.length || report.netMinutes===null) return;
            await create(path+"/proposals",{
              template,title:rule.title.trim(),candidate:rule,expected_version:active.version,
              targetItems:report.targetItems,expectedBenefit:{twin:plan},
              rollback:{version:active.version},
            });
            proposals();
          })}>{tr("转为改进提案")}</button>
        <span className="relayMeta">{tr("提案须经教师审批和两组独立试行。")}</span>
      </div>}
    </div>}
    {teacher && !mock && <GovernanceHistory classId={classId} template={template} active={active.version}
      version={version} refresh={refresh} load={load} restored={restored}/>}
  </>;
}

export function Twin(props:Props) {
  const {version,classId,refresh} = props;
  const [template,setTemplate] = useState("equipment-return");
  const [restored,setRestored] = useState(false);
  const catalog = useData("twin-templates",version,signal=>request("/relay/templates",templateList,undefined,"GET",signal));
  const url = "/classes/"+key(classId)+"/rules?template="+key(template);
  const active = useData(url,version,signal=>request(url,baseline,undefined,"GET",signal));
  return <section className="relayPanel twin" aria-label={tr("班级实验场")}>
    <div className="twinLine">
      <h2>CampusTwin · {tr("班级实验场")}</h2>
      {catalog.data && <label>{tr("班务模板")}
        <select value={template} onChange={e=>{setTemplate(e.target.value);setRestored(false);}}>
          {catalog.data.items.map(t=><option key={t.id} value={t.id}>{gatewayMessage(t.title)}</option>)}
        </select>
      </label>}
    </div>
    <p className="relayMeta">{tr("使用虚构成员和班务。模拟不会修改真实任务、发放积分或处罚学生。")}</p>
    {restored && <p role="status">{tr("已回滚并创建新版本。")}</p>}
    <Load error={catalog.error||active.error} retry={refresh}>
      {catalog.data && active.data && <Workspace key={template+":"+active.data.version} {...props}
        roles={catalog.data.items.find(t=>t.id===template)?.roles??[]} active={active.data} restored={()=>setRestored(true)}/>}
    </Load>
  </section>;
}

import type { Rule, Step } from "../../../packages/contracts/src";
import type { TwinPlan } from "../../../packages/contracts/src/twin";
import { gatewayMessage, tr } from "./i18n";
import { omitStep, scanTargets } from "./relay-data";

export function initialPlan(rule: Rule): TwinPlan {
  return {
    members: [...new Set(rule.steps.map(s => s.role))].slice(0,32).map(role => ({role, budget:8})),
    tasks: [{start:0,deadline:15,after:0},{start:0,deadline:25,after:1}],
    setupMinutes:1, dutyPoints:2,
  };
}

function NumberField({name,value,set,max=1440}:{
  name:string;value:number;set:(n:number)=>void;max?:number;
}) {
  return <label>{name}
    <input type="number" min={0} max={max} required step={max===1000?1:"any"}
      value={Number.isFinite(value)?value:""} onChange={e=>set(e.target.valueAsNumber)}/>
  </label>;
}

function Roles({name,roles,role,set}:{name:string;roles:string[];role:string;set:(role:string)=>void}) {
  return <label>{name}
    <select value={role} onChange={e=>set(e.target.value)}>
      {roles.map(r=><option value={r} key={r}>{gatewayMessage(r)}</option>)}
    </select>
  </label>;
}

export function PlanEditor({roles,plan,change}:{
  roles:string[];plan:TwinPlan;change:(plan:TwinPlan)=>void;
}) {
  const members = plan.members, tasks = plan.tasks;
  const member = (index:number, patch:Partial<TwinPlan["members"][number]>) =>
    change({...plan,members:members.map((m,i)=>i===index?{...m,...patch}:m)});
  const task = (index:number, patch:Partial<TwinPlan["tasks"][number]>) =>
    change({...plan,tasks:tasks.map((t,i)=>i===index?{...t,...patch}:t)});
  return <details className="twinEditor">
    <summary>{tr("虚构班级与时间预算")} · {members.length} {tr("人")} · {tasks.length} {tr("项班务")}</summary>
    <p className="relayMeta">{tr("按任务依赖依次排班，岗位相同的成员优先分给最早有空的人。时间从第 0 分钟算起。")}</p>
    <div className="twinGrid">
      <div>
        {members.map((m,i)=><div key={i} className="twinFields">
          <Roles name={"M"+(i+1)+" · "+tr("岗位")} roles={roles} role={m.role} set={role=>member(i,{role})}/>
          <NumberField name={"M"+(i+1)+" · "+tr("预算（分钟）")} value={m.budget} set={budget=>member(i,{budget})}/>
        </div>)}
        <div className="relayActions">
          <button type="button" className="inline" disabled={members.length>=32}
            onClick={()=>change({...plan,members:[...members,{role:roles[0],budget:8}]})}>{tr("添加成员")}</button>
          <button type="button" className="inline" disabled={members.length<=1}
            onClick={()=>change({...plan,members:members.slice(0,-1)})}>{tr("移除末位成员")}</button>
        </div>
      </div>
      <div>
        {tasks.map((t,i)=>{
          const prefix = "T"+(i+1)+" · ";
          return <div key={i} className="twinFields">
            <NumberField name={prefix+tr("开始")} value={t.start} set={start=>task(i,{start})}/>
            <NumberField name={prefix+tr("截止")} value={t.deadline} set={deadline=>task(i,{deadline})}/>
            <label>{prefix+tr("前置任务")}
              <select value={t.after} onChange={e=>task(i,{after:Number(e.target.value)})}>
                <option value={0}>{tr("无")}</option>
                {tasks.map((_,j)=>i!==j && <option key={j} value={j+1}>T{j+1}</option>)}
              </select>
            </label>
          </div>;
        })}
        <div className="relayActions">
          <button type="button" className="inline" disabled={tasks.length>=8}
            onClick={()=>change({...plan,tasks:[...tasks,{start:0,deadline:30,after:0}]})}>{tr("添加班务")}</button>
          <button type="button" className="inline" disabled={tasks.length<=1}
            onClick={()=>change({...plan,tasks:tasks.slice(0,-1).map(t=>t.after===tasks.length?{...t,after:0}:t)})}>{tr("移除末项班务")}</button>
        </div>
        <div className="twinFields">
          <NumberField name={tr("一次性改造人分钟")} value={plan.setupMinutes} set={setupMinutes=>change({...plan,setupMinutes})}/>
          <NumberField name={tr("每项履职分")} value={plan.dutyPoints} max={1000} set={dutyPoints=>change({...plan,dutyPoints})}/>
        </div>
      </div>
    </div>
  </details>;
}

function setPolicy(rule: Rule, policy: Rule["policy"], targets:string[]): Rule {
  const checks = rule.checks.filter(c => !(c.op==="set_equal" && c.key==="verify_set") &&
    !(c.op==="count_equal" && c.key==="physical_count"));
  if(policy!=="scans") checks.push({op:"count_equal",key:"physical_count",equals:targets.length});
  if(policy==="scans+physical") checks.push({op:"set_equal",key:"verify_set",set:targets});
  return {...rule,policy,checks};
}

export function RuleEditor({rule,roles,change}:{
  rule: Rule; roles:string[]; change:(rule:Rule)=>void;
}) {
  const targets = scanTargets(rule);
  const edit = (id:string, patch:Partial<Step>) => change({
    ...rule,steps:rule.steps.map(s=>s.id===id?{...s,...patch}:s),
  });
  return <>
    <div className="twinFields">
      <label>{tr("候选规则名称")}
        <input value={rule.title} required maxLength={120} pattern="[^<>]+" onChange={e=>change({...rule,title:e.target.value})}/>
      </label>
      {rule.template==="equipment-return" && targets && <label>{tr("核验方式")}
        <select value={rule.policy} onChange={e=>change(setPolicy(rule,e.target.value as Rule["policy"],targets))}>
          <option value="scans">{tr("仅扫码")}</option>
          <option value="scans+count">{tr("扫码并清点数量")}</option>
          <option value="scans+physical">{tr("扫码、清点并逐件核验")}</option>
        </select>
      </label>}
    </div>
    <details className="twinEditor">
      <summary>{tr("编辑步骤与依赖")} · {rule.steps.length}</summary>
      <p className="relayMeta">{tr("删除冗余抄写会连接其前后步骤。核验控制项受保护。")}</p>
      {rule.steps.map((s,i)=>{
        const prior = rule.dependencies.filter(([,to])=>to===s.id).map(([from])=>from);
        const prefix = gatewayMessage(s.label);
        return <fieldset key={s.id} className="twinStep">
          <legend>{i+1} · {prefix} {s.control && <span className="relayFlag">{tr("不可删除")}</span>}</legend>
          <div className="twinFields">
            <Roles name={tr("岗位")} roles={roles} role={s.role} set={role=>edit(s.id,{role})}/>
            <NumberField name={tr("人工时间")} value={s.manualMinutes} set={manualMinutes=>edit(s.id,{manualMinutes})}/>
            <label>{tr("前置步骤")}
              <select value={prior.length>1?"multiple":prior[0]??""} onChange={e=>{
                const dependencies = rule.dependencies.filter(([,to])=>to!==s.id);
                if (e.target.value) dependencies.push([e.target.value,s.id]);
                change({...rule,dependencies});
              }}>
                <option value="">{tr("无")}</option>
                {prior.length>1 && <option value="multiple" disabled>{prior.join(", ")}</option>}
                {rule.steps.filter(t=>t.id!==s.id).map(t=><option key={t.id} value={t.id}>{gatewayMessage(t.label)}</option>)}
              </select>
            </label>
            {!s.control && s.kind==="record" && !s.produces && <button type="button" className="outlined"
              aria-label={tr("删除")+" · "+prefix} onClick={()=>change(omitStep(rule,s.id))}>{tr("删除")}</button>}
          </div>
        </fieldset>;
      })}
      <p>{tr("核验条件")} · {rule.checks.map(c=>[c.op,c.key,c.equals,Array.isArray(c.set)?c.set.join(", "):undefined].filter(v=>v!==undefined).join(" ")).join(" · ")}</p>
    </details>
  </>;
}

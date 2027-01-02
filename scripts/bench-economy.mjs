// Local synthetic ablations. Build the API first. No model or database.
import assert from "node:assert/strict";
import {hardware,load} from "./capacity-harness.mjs";
import {examples} from "../apps/api/dist/packages/contracts/src/economy-demo.js";
import {compare,evaluate} from "../apps/api/dist/packages/contracts/src/economy-engine.js";
const {all181,targetIds,binaryRule3,binaryRule4}=await load("relay/cases");
const {metrics}=await load("relay/rule");
const {defaultConfig}=await load("relay/points");
const [sample,transfer]=examples();
const size=24;
for(const side of [sample.baseline,sample.candidate]){
 side.runs=Array.from({length:size},(_,i)=>({trialId:"run"+i,rows:structuredClone(side.runs[0].rows.filter(r=>!i||r.kind!=="setup"))}));
}
const {nodes}=evaluate(sample);
sample.candidate.runs.at(-1).rows[1].end+=60;
const full=()=>evaluate(sample),incremental=()=>evaluate(sample,nodes);
const samples=500;
const stats={};
for(const [name,fn] of Object.entries({full,incremental})){
 const times=[];
 const ref=full().report;
 for(let i=0;i<samples+30;i++){
  const start=performance.now();
  const result=fn();
  const dt=performance.now()-start;
  assert.deepEqual(result.report,ref);
  if(i>=30) times.push(dt);
 }
 times.sort((x,y)=>x-y);
 stats[name]={nodes:fn().recomputed,mean_ms:times.reduce((a,b)=>a+b,0)/samples,p50_ms:times[samples/2-1],p95_ms:times[.95*samples-1]};
}
const scenarios=examples().slice(1);
// Sweep the monitor duration rather than assuming either policy always wins.
const sweep=[5,10,15,20,25,30,35,40].map(m=>{
 scenarios[0].candidate.runs[0].rows[1].end=m*60;
 const r=compare({scenarios}).results;
 return {monitorMinutes:m,net:r.map(x=>x.net),frontier:r.filter(x=>x.frontier).map(x=>x.title)};
});
scenarios[0].candidate.runs[0].rows[1].end=25*60;
const {results}=compare({scenarios});
const best=a=>a.toSorted((x,y)=>y.net-x.net)[0];
const netOnly=best(results),guarded=best(results.filter(r=>r.frontier));
assert(netOnly.blocked.includes("TRANSFER") && guarded && guarded!==netOnly);
const suite=all181();
const scan=metrics(binaryRule3(targetIds()),suite),physical=metrics(binaryRule4(targetIds()),suite);
assert(scan.misplace>0 && physical.misplace===0);
const immediate=defaultConfig.improvement.points;
// Counterfactual policy comparison only. Ledger transactions are tested with MySQL.
const withheld=evaluate(transfer).report.blocked.length?immediate:0;
console.log(JSON.stringify({hardware:hardware(),synthetic:true,trialPairs:size,samples,warmup:30,...stats,
 mismatches:0,sweep,netOnly:netOnly.title,guarded:guarded.title,
 scanFalsePass:scan.misplace,physicalFalsePass:physical.misplace,caseCount:suite.length,
 immediate,withheld,modelCalls:0,peakKiB:process.resourceUsage().maxRSS},null,2));

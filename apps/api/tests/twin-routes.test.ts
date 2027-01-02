import { beforeAll, afterAll, expect, test } from "vitest";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {execute} from "../src/tools.js";
import {verifyEconomy} from "./economy-fixture.js";
import request from "supertest";
import { app } from "../src/app.js";
import { db, json, password, uid } from "../src/core.js";
import { templates } from "../src/relay/templates.js";
import { binaryRule4, targetIds } from "../src/relay/cases.js";
import { proposalRule } from "../src/relay/governance.js";
import { governedRule, ruleHistory, twinReport } from "../../../packages/contracts/src/twin.js";

const origin = "http://127.0.0.1:5173";
const headers = { Origin: origin, "X-CampusTalk": "1" };
const schoolId = uid();
const pass = randomBytes(32).toString("hex");
let api: ReturnType<typeof app>;
let teacher = "", student = "", otherSchool = "";
const learners: string[] = [];
const template = "equipment-return";
const base = templates.find((t) => t.id === template)!.defaultRule;
const candidate = proposalRule(base, {
	...base, title: "验收后入柜", policy: "scans+physical", checks: binaryRule4(targetIds()).checks,
	steps: base.steps.filter((s) => s.id !== "copy"),
});
const plan = {
	members: [...new Set(base.steps.map((s) => s.role))].map((role) => ({role,budget:8})),
	tasks: [{ start: 0, deadline: 12, after: 0 }],
	setupMinutes: 1, dutyPoints: 3,
};
const simulation = { template, candidate, plan, expected_version: 0 };
const post = (path:string, body:object, cookie=teacher, result=200) =>
	request(api).post("/api/v1/"+path).set(headers).set("Cookie",cookie).send(body).expect(result);
const get = (path:string,cookie=teacher,result=200) =>
	request(api).get("/api/v1/"+path).set("Cookie",cookie).expect(result);
beforeAll(async () => {
	if (existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");
	const target = new URL(process.env.DATABASE_URL ?? "");
	if (target.pathname !== "/campustalk_test" || !["127.0.0.1","localhost"].includes(target.hostname))
		throw Error("Use isolated local campustalk_test");
	Object.assign(process.env, {APP_SECRET:pass, ENCRYPTION_KEY:randomBytes(32).toString("hex"), FRONTEND_ORIGIN:origin});
	api = app();
	const make = async (role:string, school=schoolId) => {
		const username = uid();
		await db.user.create({data:{username,schoolId:school,role,password:await password(pass)}});
		return username;
	};
	const login = async (username:string) => (await post("auth/login",{username,password:pass},""))
		.headers["set-cookie"][0].split(";")[0];
	teacher = await login(await make("TEACHER"));
	otherSchool = await login(await make("SCHOOL_ADMIN", uid()));
	learners.push(await make("STUDENT"),await make("STUDENT"));
	student = await login(learners[0]);
});
afterAll(async () => {await db.$disconnect();});
async function room() {
	const classId = (await post("classes",{name:"实验班"})).body.data.id as string;
	const path = "classes/"+classId;
	const members = [];
	for(const username of learners) {
		const reply = await post(path+"/members",{username,role:"MEMBER"});
		members.push(reply.body.data.id as string);
	}
	return {classId,path,members};
}
test("members simulate without writing, other schools and real task payloads are refused",async () => {
	const {path,classId} = await room();
	const report = twinReport.parse((await post(path+"/twin",simulation,student)).body.data);
	expect(report.before.review.verification.misplace).toBe(12);
	expect(report.after.review.issues).toEqual([]);
	expect(report.netMinutes).toBe(2);
	expect((await post(path+"/twin",simulation)).body.data).toEqual(report);
	await post(path+"/twin",simulation,otherSchool,403);
	await post(path+"/twin",{...simulation,taskId:uid()},teacher,422);
	await post(path+"/twin",{...simulation,expected_version:1},teacher,409);
	await get(path+"/rules/history?template="+template,student,403);
	await get(path+"/rules/history?template="+template,otherSchool,403);
	await post(path+"/rules",{rule:candidate,template,status:"draft"},student,403);
	expect(await db.relayTask.count({where:{classId}})).toBe(0);
	expect(await db.pointLedger.count({where:{classId}})).toBe(0);
	expect(await db.workflowRule.count({where:{classId}})).toBe(0);
	expect(await db.improvementProposal.count({where:{classId}})).toBe(0);
});
test("a missing, reversed or unverifiable rule cannot pass review or direct equipment activation", async () => {
	const {path} = await room();
	for (const broken of [
		{...candidate, checks:[{op:"required", key:"unobserved"}]},
		{...candidate, checks:[{op:"count_equal", key:"scan_count",equals:999}]},
		{...candidate, dependencies:[["verify","verify"]]},
		{...candidate, dependencies:[["invented","verify"]]},
		{...candidate, steps:candidate.steps.filter((s)=>!s.control)},
		templates.find((t) => t.id === "cleaning-duty")!.defaultRule,
	]) {
		const proposal = (await post(path+"/proposals",{title:"待审",template:broken.template,candidate:broken})).body.data;
		expect(proposal.diff.review.issues.length).toBeGreaterThan(0);
		if (broken.template !== template) expect(proposal.diff.verification.total).toBe(0);
		else await post(path+"/rules",{template,rule:broken},teacher,409);
		const transition = path+"/proposals/"+proposal.id+"/transition";
		await post(transition,{status:"pending_approval"});
		const failed = await post(transition,{status:"trial"},teacher,409);
		expect(failed.body.error.code).toBe("UNSAFE_RULE");
	}
});
test("draft, verified proposal, independent trials, adoption, replay and rollback are atomic and version-bound",async () => {
	const {path, classId, members} = await room();
	const history = path+"/rules/history?template="+template;
	const initial = ruleHistory.parse((await get(history)).body.data);
	expect(initial.activeVersion).toBe(0);
	const draft = {template,rule:candidate,status:"draft",expected_version:0,client_request_id:uid()};
	const [a,b] = await Promise.all([post(path+"/rules",draft),post(path+"/rules",draft)]);
	expect(a.body.data.id).toBe(b.body.data.id);
	await post(path+"/rules",{...draft,rule:base},teacher,409);
	const afterDraft = ruleHistory.parse((await get(history)).body.data);
	expect(afterDraft.activeVersion).toBe(0);
	expect(afterDraft.items[0]).toMatchObject({status:"draft",version:1,diff:{removed:["copy"]}});
	const report = (await post(path+"/twin",simulation)).body.data;
	const input = {template,candidate,title:candidate.title,expected_version:0,expectedBenefit:{twin:plan},client_request_id:uid()};
	const proposed = (await post(path+"/proposals",input)).body.data;
	expect(proposed.diff.twin).toEqual(report);
	const url = path+"/proposals/"+proposed.id;
	const move = (status:string, code=200) => post(url+"/transition",{status},teacher,code);
	await move("pending_approval");
	await move("trial");
	await move("pending_settlement",409);
	for(const [i,id] of members.entries()) {
		const trial = (await post(url+"/trials",{groupLabel:"G"+i,memberIds:[id]})).body.data;
		const complete = url+"/trials/"+trial.id+"/complete";
		const evidence = {
			efforts:[{person:"M",start:0,end:60000}],original:[{person:"M",start:0,end:120000}],
			independent:{valid:true},
		};
		await post(complete,evidence,teacher,422);
		await post(complete,{...evidence,observations:[{note:"独立核对"}]});
	}
	await move("pending_settlement",409);
	await verifyEconomy(api,classId,proposed.id,teacher);
	await move("pending_settlement");
	await move("adopted");
	const adopted = ruleHistory.parse((await get(history)).body.data);
	expect(adopted.activeVersion).toBe(2);
	expect(adopted.items[0].proposalId).toBe(proposed.id);
	expect((await post(path+"/proposals",input)).body.data.id).toBe(proposed.id);
	await post(path+"/proposals",{...input,client_request_id:uid()},teacher,409);
	const rollback = {template,expected_version:2,target_version:0,client_request_id:uid(),reason:"复核交接"};
	await post(path+"/rules/rollback",rollback,student,403);
	await post(path+"/rules/rollback",rollback,otherSchool,403);
	await post(path+"/rules/rollback",{...rollback,target_version:1},teacher,409);
	const restore = () => post(path+"/rules/rollback",rollback);
	const [first,second] = await Promise.all([restore(),restore()]);
	expect(first.body.data).toMatchObject({version:3,restoredFrom:0});
	expect(first.body.data).toEqual(second.body.data);
	await post(path+"/rules/rollback",{...rollback,reason:"不同理由"},teacher,409);
	await post(path+"/rules/rollback",{...rollback,client_request_id:uid()},teacher,409);
	const final = ruleHistory.parse((await get(history)).body.data);
	expect(final.activeVersion).toBe(3);
	expect(final.active).toEqual(initial.active);
	expect(final.items.map((r) => r.status)).toEqual(["active","superseded","draft"]);
	expect(final.items[0]).toMatchObject({reason:"复核交接",restoredFrom:0,baseVersion:2});
	expect((await get(path+"/proposals")).body.data[0].status).toBe("superseded");
	expect(await db.audit.count({where:{target:first.body.data.id,action:"relay.rule.rollback"}})).toBe(1);
	expect((await post(path+"/twin",{...simulation,expected_version:3,replay_version:0})).body.data).toEqual(report);
	await post(path+"/twin",{...simulation,expected_version:3,replay_version:2},student,403);
	expect(await db.relayTask.count({where:{classId}})).toBe(0);
	expect(await db.pointLedger.count({where:{classId}})).toBe(0);
});

test("a rule saved by v0.6 remains readable after the stricter v0.7 governance limits", async () => {
	const { path, classId } = await room();
	const legacy = {
		...templates.find((t) => t.id === "cleaning-duty")!.defaultRule,
		title: "旧版规则".repeat(40),
		steps: templates.find((t) => t.id === "cleaning-duty")!.defaultRule.steps.map((step) => ({
			...step,
			role: step.role + " ".repeat(90),
			manualMinutes: 2000,
		})),
	};
	await db.workflowRule.create({
		data: { classId, template: "cleaning-duty", version: 1, title: legacy.title, body: json(legacy), status: "active", createdBy: "legacy" },
	});
	const history = ruleHistory.parse((await get(path + "/rules/history?template=cleaning-duty")).body.data);
	expect(history.activeVersion).toBe(1);
	expect(history.active.title).toBe(legacy.title);
	expect((await get(path + "/rules?template=cleaning-duty")).body.data.version).toBe(1);
	const cleaned = governedRule.parse(templates.find((t) => t.id === "cleaning-duty")!.defaultRule);
	const saved = await post(path + "/rules", { template: "cleaning-duty", rule: cleaned, status: "active", expected_version: 1, client_request_id: uid() });
	expect(saved.body.data.version).toBe(2);
});

test("improvement point approval shares the active-membership and rule gate with adoption", async () => {
	const { path, classId, members } = await room();
	const input = { template, candidate, title: candidate.title, expected_version: 0, client_request_id: uid() };
	const proposed = (await post(path + "/proposals", input)).body.data;
	const url = path + "/proposals/" + proposed.id;
	await post(url + "/transition", { status: "pending_approval" });
	await post(url + "/transition", { status: "trial" });
	for (const [i, id] of members.entries()) {
		const trial = (await post(url + "/trials", { groupLabel: "G" + i, memberIds: [id] })).body.data;
		await post(url + "/trials/" + trial.id + "/complete", {
			efforts: [{ person: "M", start: 0, end: 60000 }],
			original: [{ person: "M", start: 0, end: 120000 }],
			independent: { valid: true },
			observations: [{ note: "独立核对" }],
		});
	}
	await get(path+"/economy",student,403);
 await get(path+"/economy",otherSchool,403);
 const {input:obs,save}=await verifyEconomy(api,classId,proposed.id,teacher);
 const call=async(role:string,room=classId)=>execute(await db.user.findFirstOrThrow({where:{schoolId,role}}),"get_economic_evidence",{classId:room},new AbortController().signal,uid(),"");
 await expect(call("STUDENT")).rejects.toMatchObject({status:403});
 await expect(call("TEACHER",uid())).rejects.toMatchObject({status:403});
 const answer=await call("TEACHER");
 expect(answer.result).toMatchObject({items:[{sample:{net:120}}]});
 expect(JSON.stringify(answer.result)).not.toContain(members[0]);
 await post(url + "/transition", { status: "pending_settlement" });
	await post(url + "/transition", { status: "adopted" });
	const pending = (await post(path + "/points/settle", {
		kind: "improvement", recipientType: "group", recipientId: "G1", proposalId: proposed.id, reason: "独立试行完成",
	})).body.data;
	await post(path+"/points/settle",{kind:"improvement",recipientType:"group",recipientId:"another",proposalId:proposed.id,reason:"duplicate"},teacher,409);
 await db.classMember.update({ where: { id: members[0] }, data: { active: false } });
	const blocked = await post(path + "/points/" + pending.id + "/review", { approve: true }, teacher, 409);
	expect(blocked.body.error.code).toBe("INACTIVE_MEMBER");
	await db.classMember.update({ where: { id: members[0] }, data: { active: true } });
	const approved = await post(path + "/points/" + pending.id + "/review", { approve: true }, teacher);
	expect(approved.body.data.status).toBe("approved");
 const correction={...obs,expected_revision:2,client_request_id:uid(),reason:"supervision omitted"};
 correction.action.scenario.candidate.runs[0].rows[0].end=130;
 const corrected=(await save(correction)).body.data;
 expect(corrected.report.blocked).toContain("TRANSFER");
 expect(corrected.recomputed).toBe(1);
 await save({...correction,expected_revision:3,client_request_id:uid(),action:{kind:"confirm",digest:corrected.digest,completeLabor:true}},409);
 const info=(await get(path+"/economy")).body.data;
 expect(info.verified).toBeNull();
 expect(info.plans[0].review).toEqual([pending.id]);
 expect((await get(path+"/economy/records?proposalId="+proposed.id)).body.data.items).toHaveLength(3);
 await post(path+"/points/settle",{kind:"improvement",recipientType:"group",recipientId:"G1",proposalId:proposed.id,reason:"retry"},teacher,409);
 expect(await db.pointLedger.count({where:{classId,status:"approved"}})).toBe(1);
});

test("rollback rejects an unsafe stored target, keeps the default baseline exception and replays actual status", async () => {
	const { path, classId } = await room();
	const unsafe = { ...base, title: "旧的不安全规则", checks: [{ op: "required" as const, key: "unobserved" }] };
	await db.workflowRule.createMany({ data: [
		{ classId, template, version: 1, title: unsafe.title, body: json(unsafe), status: "superseded", createdBy: "legacy" },
		{ classId, template, version: 2, title: candidate.title, body: json(candidate), status: "active", createdBy: "legacy" },
	] });
	const blocked = await post(path + "/rules/rollback", { template, expected_version: 2, target_version: 1, reason: "恢复旧版", client_request_id: uid() }, teacher, 409);
	expect(blocked.body.error.code).toBe("UNSAFE_RULE");
	const baseline = { template, expected_version: 2, target_version: 0, reason: "恢复默认基线", client_request_id: uid() };
	const restored = await post(path + "/rules/rollback", baseline);
	expect(restored.body.data).toMatchObject({ version: 3, status: "active" });
	await post(path + "/rules", { template, rule: candidate, status: "active", expected_version: 3, client_request_id: uid() });
	const replay = await post(path + "/rules/rollback", baseline);
	expect(replay.body.data).toMatchObject({ id: restored.body.data.id, version: 3, status: "superseded" });
});

test("study exports are scoped, idempotent and isolated from trial economics", async () => {
 const {path}=await room();
 const url=path+"/economy/experiments";
 const input={client_request_id:uid(),synthetic:true,group:"D",task:"T1",scope:"12 kits",standard:"physical",
  people:2,start:"2027-01-01T08:00:00Z",end:"2027-01-01T08:01:00Z",
  personSeconds:110,operations:4,rework:0,quality:"12/12",completed:true,ai:false,
  modelCents:null,feedback:"fictional",source:"synthetic"};
 await post(url,input,student,403);
 await post(url,{...input,personSeconds:121},teacher,422);
 const [a,b]=await Promise.all([post(url,input),post(url,input)]);
 expect(a.body.data.id).toBe(b.body.data.id);
 await post(url,{...input,group:"C"},teacher,409);
 await get(url,student,403);
 await get(url,otherSchool,403);
 expect((await get(url)).body.data.items).toMatchObject([{data:input}]);
 expect((await get(path+"/economy")).body.data.verified).toBeNull();
});

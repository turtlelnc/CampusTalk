import { type Routes } from "./routes.js";
import * as economy from "../economy/service.js";
import * as relay from "../relay/service.js";
import { check, db } from "../core.js";
import { z } from "zod";

// CampusRelay 路由：班级、成员、班务任务、规则版本、改进提案、试行、积分与收益。
export function relayRoutes({ route }: Routes) {
 route("get","/classes/:id/economy",(u,id,r)=>economy.overview(u,id,r.query));
 route("post","/classes/:id/economy/compare",(u,id,r)=>economy.simulateCosts(u,id,r.body));
 route("post","/classes/:id/economy/records",(u,id,r)=>economy.record(u,id,r.body));
 route("get","/classes/:id/economy/records",(u,id,r)=>economy.history(u,id,r.query));
 route("post","/classes/:id/economy/experiments",(u,id,r)=>economy.experiment(u,id,r.body));
 route("get","/classes/:id/economy/experiments",(u,id)=>economy.exportStudies(u,id));
 route("get", "/classes", (u) => relay.listClasses(u));
	route("post", "/classes", (u, _id, req) => relay.createClass(u, req.body));
	route("get", "/classes/:id", (u, id) => relay.classView(u, id));
	route("patch", "/classes/:id", (u, id, req) => relay.updateClass(u, id, req.body));
	route("post", "/classes/:id/members", (u, id, req) => relay.addMember(u, id, req.body));
	route("patch", "/classes/:id/members/:memberId", (u, id, req) =>
		relay.updateMember(u, id, z.string().parse(req.params.memberId), req.body),
	);
	route("get", "/relay/templates", () => ({ items: relay.templateList() }));
	route("get", "/relay/demo", () => relay.demoOverview());
	route("post", "/relay/verify", (u, _id, req) => relay.runVerification(u, req.body));
	route("post", "/relay/counter-examples", (u, _id, req) => relay.saveCounterExample(u, req.body));
	route("get", "/relay/counter-examples", (u, _id, req) =>
		relay.listCounterExamples(u, req.query),
	);

	// 规则版本
	route("get", "/classes/:id/rules", (u, id, req) =>
		relay.activeRule(u, id, z.string().parse(req.query.template)),
	);
	route("post", "/classes/:id/rules", (u, id, req) => relay.saveRule(u, id, req.body));

	route("get", "/classes/:id/rules/history", (u, id, req) => relay.history(u, id, req.query));
	route("post", "/classes/:id/rules/rollback", (u, id, req) => relay.rollback(u, id, req.body));
	route("post", "/classes/:id/twin", (u, id, req) => relay.twin(u, id, req.body));

	// 班务任务
	route("get", "/classes/:id/tasks", (u, id, req) =>
		relay.listTasks(u, id, req.query as Record<string, unknown>),
	);
	route("post", "/classes/:id/tasks", (u, id, req) => relay.createTask(u, id, req.body));
	route("get", "/classes/:id/tasks/:taskId", (u, id, req) =>
		relay.taskView(u, id, z.string().parse(req.params.taskId)),
	);
	route("post", "/classes/:id/tasks/:taskId/actions", (u, id, req) =>
		relay.taskAction(u, id, z.string().parse(req.params.taskId), req.body),
	);

	// 改进提案与交接
	route("get", "/classes/:id/proposals", (u, id) => relay.listProposals(u, id));
	route("post", "/classes/:id/proposals", (u, id, req) => relay.proposeImprovement(u, id, req.body));
	route("post", "/classes/:id/proposals/:proposalId/transition", (u, id, req) =>
		relay.proposalTransition(u, id, z.string().parse(req.params.proposalId), req.body),
	);
	route("get", "/classes/:id/proposals/:proposalId/handover", (u, id, req) =>
		relay.handoverCard(u, id, z.string().parse(req.params.proposalId)),
	);
	route("post", "/classes/:id/proposals/:proposalId/trials", (u, id, req) =>
		relay.createTrial(u, id, z.string().parse(req.params.proposalId), req.body),
	);
	route("get", "/classes/:id/proposals/:proposalId/trials", (u, id, req) =>
		relay.listTrials(u, id, z.string().parse(req.params.proposalId)),
	);
	route("post", "/classes/:id/proposals/:proposalId/trials/:trialId/complete", (u, id, req) =>
		relay.completeTrial(
			u,
			id,
			z.string().parse(req.params.proposalId),
			z.string().parse(req.params.trialId),
			req.body,
		),
	);

	// 积分
	route("get", "/classes/:id/points", (u, id) => relay.pointsSummary(u, id));
	route("post", "/classes/:id/points/settle", (u, id, req) => relay.settlePoints(u, id, req.body));
	route("post", "/classes/:id/points/:entryId/review", (u, id, req) =>
		relay.reviewPoints(u, id, z.string().parse(req.params.entryId), req.body),
	);
	route("post", "/classes/:id/points/:entryId/appeal", (u, id, req) =>
		relay.appealPoints(u, id, z.string().parse(req.params.entryId), req.body),
	);
	route("post", "/classes/:id/points/appeals/:appealId/decide", (u, id, req) =>
		relay.decideAppeal(u, id, z.string().parse(req.params.appealId), req.body),
	);

	// 收益
	route("get", "/classes/:id/benefit", (u, id, req) =>
		relay.benefitFor(u, id, typeof req.query.proposalId === "string" ? req.query.proposalId : undefined),
	);
}

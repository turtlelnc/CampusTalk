import request from "supertest";
import { expect } from "vitest";
import type { app } from "../src/app.js";
import { uid } from "../src/core.js";
import {
	dashboard,
	record,
	type Scenario,
} from "../../../packages/contracts/src/economy.js";

export async function verifyEconomy(
	api: ReturnType<typeof app>,
	classId: string,
	proposalId: string,
	cookie: string,
) {
	const path = "/api/v1/classes/" + classId + "/economy";
	const res = await request(api).get(path).set("Cookie", cookie).expect(200);
	const plan = dashboard
		.parse(res.body.data)
		.plans.find((p) => p.id === proposalId)!;
	expect(plan.blocker).toBe("ECONOMY_REQUIRED");
	function side(field: "original" | "revised") {
		return {
			scope: plan.template,
			standard: "all items",
			weeks: 1,
			quality: 100,
			risk: 0,
			modelCents: null,
			serverCents: null,
			runs: plan.trials.map((t) => ({
				trialId: t.id,
				rows: t.members.map((m, i) => ({
					person: m.id,
					role: m.role,
					step: "handover",
					kind: "work" as const,
					start: 0,
					end:
						Math.floor(t[field] / t.members.length) +
						Number(i < t[field] % t.members.length),
				})),
			})),
		};
	}
	const scenario: Scenario = {
		title: plan.title,
		goal: "reduce paperwork",
		assumption: "same scope",
		origin: "trial",
		baseline: side("original"),
		candidate: side("revised"),
		maxIncrease: 0,
		hourlyValueCents: null,
		expectedSeconds: null,
		source: "fictional",
	};
	const save = (body: object, status = 200) =>
		request(api)
			.post(path + "/records")
			.set({
				Origin: "http://127.0.0.1:5173",
				"X-CampusTalk": "1",
				Cookie: cookie,
			})
			.send(body)
			.expect(status);
	const input = {
		client_request_id: uid(),
		proposalId,
		expected_revision: 0,
		reason: "fixture",
		action: { kind: "observe", scenario },
	};
	const forged = structuredClone(input);
	forged.action.scenario.baseline.runs[0].rows[0].end++;
	await save(forged, 409);
	forged.action.scenario.baseline.runs[0].rows[0].person = uid();
	await save(forged, 422);
	const observed = record.parse((await save(input)).body.data);
	expect((await save(input)).body.data.id).toBe(observed.id);
	const sign = {
		...input,
		expected_revision: 1,
		client_request_id: uid(),
		action: { kind: "confirm", digest: observed.digest, completeLabor: true },
	};
	await save(
		{ ...sign, action: { ...sign.action, completeLabor: false } },
		422,
	);
	await save({ ...sign, action: { ...sign.action, digest: uid() } }, 409);
	const [a, b] = await Promise.all([save(sign), save(sign)]);
	expect(a.body.data.id).toBe(b.body.data.id);
	expect(record.parse(a.body.data)).toMatchObject({
		confirmed: true,
		revision: 2,
		recomputed: 0,
	});
	await save({ ...sign, client_request_id: uid() }, 409);
	return { input, save };
}

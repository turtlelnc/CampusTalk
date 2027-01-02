import type {
	Draft,
	LearningAction,
	Progress,
} from "../../../../packages/contracts/src/learning.js";
import { check } from "../core.js";

export function initial(): Progress {
	return {
		step: "original",
		stage: "retry",
		hints: 0,
		pending: false,
		due: null,
		entries: [],
	};
}

// Compare exact decimals without float rounding or expression evaluation.
export function decimal(value: string) {
	const match = /^(-?)(\d{1,15})(?:\.(\d{1,10}))?$/.exec(value.trim());
	if (!match) return null;
	const integer = match[2].replace(/^0+(?=\d)/, "");
	const fraction = match[3]?.replace(/0+$/, "");
	return (
		(integer === "0" && !fraction ? "" : match[1]) +
		integer +
		(fraction ? "." + fraction : "")
	);
}
const day = 86_400_000;
export function advance(
	input: Progress,
	material: Draft,
	action: LearningAction,
	now: Date,
): Progress {
	const p = structuredClone(input);
	check(p.step !== "done" && p.entries.length < 150, 409, "LOOP_CLOSED");
	const at = now.toISOString(),
		step = p.step;
	function record(
		outcome: Progress["entries"][number]["outcome"],
		text?: string,
	) {
		p.entries.push({ at, kind: action.kind, step, outcome, text });
	}
	if (action.kind === "hint") {
		check(p.hints < 2 && !p.pending, 409, "NO_MORE_HINTS");
		p.hints++;
		record("recorded");
		return p;
	}
	if (action.kind === "schedule") {
		check(step === "review" && !p.pending, 409);
		p.due = new Date(now.getTime() + action.days * day).toISOString();
		record("recorded", p.due);
		return p;
	}
	if (action.kind === "explain") {
		check(step === "explain" && !p.pending, 409);
		record("recorded", action.reason);
		p.step = "variant";
		p.stage = "verify";
		return p;
	}
	check(step !== "explain", 409);
	let correct: boolean;
	if (action.kind === "assess") {
		check(p.pending, 409);
		correct = action.correct;
		record(correct ? "correct" : "incorrect", action.reason);
		p.pending = false;
	} else {
		check(!p.pending, 409);
		if (step === "review")
			check(p.due && Date.parse(p.due) <= now.getTime(), 409, "REVIEW_NOT_DUE");
		const expected =
			material[step === "variant" ? "variant" : "original"].answer;
		if (expected === undefined) {
			record("pending", action.answer);
			p.pending = true;
			p.stage = "verify";
			return p;
		}
		const actual = decimal(action.answer);
		check(actual !== null, 422, "DECIMAL_EXPECTED");
		correct = actual === decimal(expected);
		record(correct ? "correct" : "incorrect", action.answer);
	}
	if (!correct) {
		p.stage = "understand";
		if (step === "review") {
			p.step = "explain";
			p.due = null;
		}
	} else if (step === "original") {
		p.step = "explain";
		p.stage = "understand";
	} else if (step === "variant") {
		const errors = p.entries.filter((x) => x.outcome === "incorrect").length;
		const days = errors >= 2 ? 1 : errors === 1 || p.hints ? 2 : 3;
		p.step = "review";
		p.stage = "review";
		p.due = new Date(now.getTime() + days * day).toISOString();
	} else {
		p.step = "done";
		p.stage = "verified";
		p.due = null;
	}
	return p;
}

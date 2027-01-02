import { test, expect } from "vitest";
import { ruleSchema } from "../../../packages/contracts/src";
import { confirmPhysical, omitStep, scanTargets } from "./relay-data";

const example = ruleSchema.parse({
  title: "Return",
  template: "equipment-return",
  goal: "Confirm items",
  version: 1,
  policy: "scans+count",
  steps: ["scan", "copy", "verify", "count"].map((id) => ({
    id,
    label: id,
    role: "member",
    kind: id === "copy" ? "record" : id,
    manualMinutes: 2,
    operations: 1,
    control: id === "verify",
  })),
  dependencies: [
    ["scan", "copy"],
    ["scan", "copy"],
    ["copy", "count"],
    ["copy", "verify"],
    ["scan", "verify"],
  ],
  checks: [
    { op: "set_equal", key: "scan_set", set: ["alpha", "beta"] },
    { op: "count_equal", key: "physical_count", equals: 2 },
  ],
});
test("a proposal cannot remove a control, drop the ordering or mutate its source", () => {
  expect(omitStep(example, "verify")).toBe(example);
  const updated = omitStep(example, "copy");
  expect(updated.dependencies).toEqual([
    ["scan", "verify"],
    ["scan", "count"],
  ]);
  expect(updated.steps.map((s) => s.id)).toEqual(["scan", "verify", "count"]);
  expect(example.steps).toHaveLength(4);
  expect(example.dependencies).toHaveLength(5);
});
test("a verification proposal retains the exact scan IDs and uses the human verification step once", () => {
  const next = confirmPhysical(example);
  expect(next.policy).toBe("scans+physical");
  expect(scanTargets(next)).toEqual(["alpha", "beta"]);
  expect(next.checks.at(-1)).toEqual({
    op: "set_equal",
    key: "verify_set",
    set: ["alpha", "beta"],
  });
  expect(confirmPhysical(next)).toEqual(next);
  const missing = {
    ...example,
    steps: example.steps.filter((s) => !s.control),
  };
  expect(confirmPhysical(missing)).toBe(missing);
  expect(example.policy).toBe("scans+count");
});

import type { Rule } from "../../../packages/contracts/src";
import { useRef } from "react";
import { z } from "zod";
import { clientId, request } from "./api";
import type { Detail } from "./Classroom";
const teacherRoles = ["HOMEROOM", "SUBJECT_TEACHER"];
export const isTeacher = (role: string) => teacherRoles.includes(role);

export interface TabProps {
  classId: string;
  detail: Detail;
  role: string;
  version: number;
  refresh: () => void;
}

// Preserve an id after network failures only for an unchanged command.
export function useCreation() {
  const pending = useRef<{ signature: string; id: string } | null>(null);
  return async (path: string, body: object) => {
    const signature = JSON.stringify([path, body]);
    if (pending.current?.signature !== signature)
      pending.current = { signature, id: clientId() };
    const result = await request(path, z.looseObject({ id: z.string() }), {
      ...body,
      client_request_id: pending.current.id,
    });
    pending.current = null;
    return result;
  };
}

// Preserve the order of remaining steps when omitting a redundant action.
export function omitStep(rule: Rule, id: string): Rule {
  const selected = rule.steps.find((s) => s.id === id);
  if (!selected || selected.control) return rule;
  const retained = new Set(
    rule.steps.filter((s) => s.id !== id).map((s) => s.id),
  );
  const before = new Set<string>(),
    after = new Set<string>();
  const edges = new Map<string, Set<string>>();
  const dependencies: Rule["dependencies"] = [];
  function edge(from: string, to: string) {
    const next = edges.get(from) ?? new Set<string>();
    if (!next.has(to)) dependencies.push([from, to]);
    next.add(to);
    edges.set(from, next);
  }
  for (const [from, to] of rule.dependencies) {
    if (to === id && retained.has(from)) before.add(from);
    else if (from === id && retained.has(to)) after.add(to);
    else if (from !== id && to !== id) edge(from, to);
  }
  for (const from of before)
    for (const to of after) if (from !== to) edge(from, to);
  return {
    ...rule,
    steps: rule.steps.filter((s) => s.id !== id),
    dependencies,
  };
}
export function scanTargets(rule?: Rule) {
  const expected = rule?.checks.find(
    (c) => c.op === "set_equal" && c.key === "scan_set",
  )?.set;
  return expected &&
    Array.isArray(expected) &&
    expected.length &&
    expected.every((item) => typeof item === "string")
    ? z.array(z.string()).parse(expected)
    : undefined;
}
export function confirmPhysical(rule: Rule): Rule {
  const expected = scanTargets(rule);
  if (!expected || !rule.steps.some((s) => s.kind === "verify" && s.control))
    return rule;
  const checks = rule.checks.some(
    (c) => c.op === "set_equal" && c.key === "verify_set",
  )
    ? rule.checks
    : [...rule.checks, { op: "set_equal", key: "verify_set", set: expected }];
  return { ...rule, policy: "scans+physical", checks };
}

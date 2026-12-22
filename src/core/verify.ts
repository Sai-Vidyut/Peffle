import { z } from "zod";
import type { PolicyConfig } from "./types.js";
import { ConfigValidationError } from "./errors.js";
import { PeffleStorage } from "./storage.js";
import { checkPolicy } from "./policy.js";

const caseSchema = z
  .object({
    action: z.string().min(1),
    resource: z.string().optional(),
    amount: z.number().finite().nonnegative().optional(),
    agent: z
      .object({ agentId: z.string().min(1), principal: z.string().optional() })
      .strict()
      .optional(),
    /** Rule ID that must refuse this call. `"default"` is the default-deny. */
    refusedBy: z.string().min(1).optional(),
    /** Rule ID that must send this call to approval. */
    requiresApproval: z.string().min(1).optional(),
    /** Control case: the call must be allowed. */
    allowed: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (c) => [c.refusedBy, c.requiresApproval, c.allowed].filter((v) => v !== undefined).length === 1,
    { message: "Each case needs exactly one of refusedBy, requiresApproval, allowed" }
  );

export type VerifyCase = z.infer<typeof caseSchema>;

export function parseVerifyCases(raw: unknown): VerifyCase[] {
  const result = z.array(caseSchema).min(1).safeParse(raw);
  if (!result.success) {
    throw new ConfigValidationError("Invalid verify cases", result.error.issues);
  }
  return result.data;
}

/**
 * KILLED: the call was stopped by the expected rule.
 * SURVIVED: the call was allowed, or stopped by a different rule.
 * INERT: a control call that should be allowed was stopped.
 * OK: a control call was allowed.
 */
export type CaseVerdict = "KILLED" | "SURVIVED" | "INERT" | "OK";

export interface CaseResult {
  index: number;
  case: VerifyCase;
  verdict: CaseVerdict;
  /** What happened, for example `denied by rule "weekly"`. */
  observed: string;
}

export interface VerifyReport {
  results: CaseResult[];
  /** Budget and deny rules that no case expects to refuse a call. Never counted as a pass. */
  unproven: string[];
  ok: boolean;
}

// "default" and "kill-switch" are decision IDs the engine emits itself, and a shared ID would let one
// rule's refusal count as proof for another.
function assertUnambiguousRuleIds(policy: PolicyConfig): void {
  const seen = new Set<string>(["default", "kill-switch"]);
  for (const id of [...policy.budgets.map((b) => b.id), ...policy.actions.map((a) => a.id)]) {
    if (seen.has(id)) {
      throw new ConfigValidationError(`Rule ID "${id}" is duplicated or reserved; verify needs unique IDs`, []);
    }
    seen.add(id);
  }
}

function describe(d: ReturnType<typeof checkPolicy>): string {
  if (d.outcome === "allow") return "allowed";
  if (d.outcome === "deny") return `denied by rule "${d.rule}"`;
  return `approval required by rule "${d.ruleId}"`;
}

function evaluate(policy: PolicyConfig, c: VerifyCase): ReturnType<typeof checkPolicy> {
  // Fresh empty storage per case: no earlier case can affect this one, and the real ledger is untouched.
  const storage = new PeffleStorage(":memory:");
  try {
    return checkPolicy(storage, policy, {
      agent: c.agent ?? { agentId: "peffle-verify" },
      action: c.action,
      resource: c.resource,
      amount: c.amount,
    });
  } finally {
    storage.close();
  }
}

/**
 * Check that each listed call is stopped by the rule the case names. A call stopped by a
 * different rule counts as SURVIVED, so default-deny cannot hide a deleted cap.
 * Single-call only: storage is empty, so a cap that trips on accumulated spend cannot be proven.
 */
export function verifyPolicy(policy: PolicyConfig, rawCases: unknown): VerifyReport {
  const cases = parseVerifyCases(rawCases);
  assertUnambiguousRuleIds(policy);
  const results: CaseResult[] = cases.map((c, index) => {
    const decision = evaluate(policy, c);
    const observed = describe(decision);
    let verdict: CaseVerdict;
    if (c.allowed) {
      verdict = decision.outcome === "allow" ? "OK" : "INERT";
    } else if (c.refusedBy !== undefined) {
      verdict = decision.outcome === "deny" && decision.rule === c.refusedBy ? "KILLED" : "SURVIVED";
    } else {
      verdict =
        decision.outcome === "require_approval" && decision.ruleId === c.requiresApproval
          ? "KILLED"
          : "SURVIVED";
    }
    return { index, case: c, verdict, observed };
  });

  const proven = new Set(
    cases.flatMap((c) => [c.refusedBy, c.requiresApproval].filter((v): v is string => v !== undefined))
  );
  const unproven = [
    ...policy.budgets.map((b) => b.id),
    ...policy.actions.filter((a) => a.effect === "deny").map((a) => a.id),
  ].filter((id) => !proven.has(id));

  const ok = unproven.length === 0 && results.every((r) => r.verdict === "KILLED" || r.verdict === "OK");
  return { results, unproven, ok };
}

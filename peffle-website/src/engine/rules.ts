import policy from "./policy.json";

/**
 * A small browser copy of the parts of Peffle's policy logic this demo uses.
 * It is NOT the library. test/parity.test.ts checks it against the real package.
 */
export interface Request {
  action: string;
  resource?: string;
  amount?: number;
}

export type Decision =
  | { outcome: "allow"; rule: string }
  | { outcome: "require_approval"; rule: string }
  | { outcome: "deny"; rule: string };

export const POLICY = policy;

/** `spent` is the total already refunded today. `approved` means a person signed off. */
export function decide(request: Request, spent: number, approved = false): Decision {
  const rule = POLICY.actions.find((candidate) => {
    const match = candidate.match as { action: string; resource?: string };
    return match.action === request.action && (!match.resource || match.resource === request.resource);
  });

  if (!approved && !rule) return { outcome: "deny", rule: "default" };

  const budget = POLICY.budgets.find((b) => b.match.action === request.action);
  if (budget && spent + (request.amount ?? 0) > budget.limit) {
    return { outcome: "deny", rule: budget.id };
  }

  if (!approved && rule?.effect === "require_approval") {
    return { outcome: "require_approval", rule: rule.id };
  }
  return { outcome: "allow", rule: rule?.id ?? "approved" };
}

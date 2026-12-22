export abstract class PeffleError extends Error {
  abstract readonly code: string;
}

export class ConfigValidationError extends PeffleError {
  readonly code = "CONFIG_INVALID";
  constructor(
    message: string,
    readonly issues: unknown[]
  ) {
    super(message);
    this.name = "ConfigValidationError";
  }
}

export class AgentKilledError extends PeffleError {
  readonly code = "AGENT_KILLED";
  constructor(
    readonly agentId: string,
    readonly reason?: string
  ) {
    super(reason ? `Agent ${agentId} is killed: ${reason}` : `Agent ${agentId} is killed`);
    this.name = "AgentKilledError";
  }
}

export class PolicyDeniedError extends PeffleError {
  readonly code = "POLICY_DENIED";
  constructor(
    message: string,
    readonly eventId: string,
    readonly ruleId?: string
  ) {
    super(message);
    this.name = "PolicyDeniedError";
  }
}

export class BudgetExceededError extends PeffleError {
  readonly code = "BUDGET_EXCEEDED";
  constructor(
    readonly limit: number,
    readonly spent: number,
    readonly eventId: string,
    readonly ruleId?: string
  ) {
    super(`Budget exceeded: spent ${spent} would exceed limit ${limit}`);
    this.name = "BudgetExceededError";
  }
}

const approvalRedemptionTokens = new WeakMap<ApprovalRequiredError, string>();

export class ApprovalRequiredError extends PeffleError {
  readonly code = "APPROVAL_REQUIRED";
  constructor(readonly eventId: string, token: string) {
    super(`Approval required for event ${eventId}`);
    this.name = "ApprovalRequiredError";
    approvalRedemptionTokens.set(this, token);
  }
}

/** Redemption credential for trusted callers; not enumerable on the error object. */
export function getApprovalRedemption(err: ApprovalRequiredError): {
  eventId: string;
  token: string;
} {
  const token = approvalRedemptionTokens.get(err);
  if (!token) {
    throw new Error("Approval redemption credentials are unavailable");
  }
  return { eventId: err.eventId, token };
}

export class InvalidAmountError extends PeffleError {
  readonly code = "INVALID_AMOUNT";
  constructor(readonly amount: unknown) {
    super("Action amount must be a finite non-negative number");
    this.name = "InvalidAmountError";
  }
}

export class AmountRequiredError extends PeffleError {
  readonly code = "AMOUNT_REQUIRED";
  constructor(readonly budgetRuleId: string) {
    super(
      `Budget rule ${budgetRuleId} applies to this action, so the request needs an amount ` +
        `(or set defaults.onMissingAmount to "treat_as_zero")`
    );
    this.name = "AmountRequiredError";
  }
}

export class PrincipalRequiredError extends PeffleError {
  readonly code = "PRINCIPAL_REQUIRED";
  constructor(readonly budgetRuleId: string) {
    super(`Agent principal is required for budget rule ${budgetRuleId}`);
    this.name = "PrincipalRequiredError";
  }
}

export class ApprovalTimeoutError extends PeffleError {
  readonly code = "APPROVAL_TIMEOUT";
  constructor(readonly eventId: string) {
    super(`Approval timed out for event ${eventId}`);
    this.name = "ApprovalTimeoutError";
  }
}

export class ApprovalDeniedError extends PeffleError {
  readonly code = "APPROVAL_DENIED";
  constructor(
    readonly eventId: string,
    readonly reason?: string
  ) {
    super(reason ?? `Approval denied for event ${eventId}`);
    this.name = "ApprovalDeniedError";
  }
}

export class ApprovalNotFoundError extends PeffleError {
  readonly code = "APPROVAL_NOT_FOUND";
  constructor(readonly eventId: string) {
    super(`Approval not found for event ${eventId}`);
    this.name = "ApprovalNotFoundError";
  }
}

export class ApprovalNotYetGrantedError extends PeffleError {
  readonly code = "APPROVAL_NOT_YET_GRANTED";
  constructor(readonly eventId: string) {
    super(`Approval not yet granted for event ${eventId}`);
    this.name = "ApprovalNotYetGrantedError";
  }
}

export class ApprovalAlreadyResolvedError extends PeffleError {
  readonly code = "APPROVAL_ALREADY_RESOLVED";
  constructor(readonly eventId: string) {
    super(`Approval already resolved for event ${eventId}`);
    this.name = "ApprovalAlreadyResolvedError";
  }
}

export class ApprovalAlreadyConsumedError extends PeffleError {
  readonly code = "APPROVAL_ALREADY_CONSUMED";
  constructor(readonly eventId: string) {
    super(`Approval already consumed for event ${eventId}`);
    this.name = "ApprovalAlreadyConsumedError";
  }
}

export class ApprovalExpiredError extends PeffleError {
  readonly code = "APPROVAL_EXPIRED";
  constructor(
    readonly eventId: string,
    readonly expiresAt: string
  ) {
    super(`Approval expired for event ${eventId} at ${expiresAt}`);
    this.name = "ApprovalExpiredError";
  }
}

export class ApprovalFingerprintMismatchError extends PeffleError {
  readonly code = "APPROVAL_FINGERPRINT_MISMATCH";
  constructor(readonly eventId: string) {
    super(`Request fingerprint does not match approved action for event ${eventId}`);
    this.name = "ApprovalFingerprintMismatchError";
  }
}

export class ApprovalTokenInvalidError extends PeffleError {
  readonly code = "APPROVAL_TOKEN_INVALID";
  constructor(readonly eventId: string) {
    super(`Invalid approval token for event ${eventId}`);
    this.name = "ApprovalTokenInvalidError";
  }
}

export class StorageError extends PeffleError {
  readonly code = "STORAGE_ERROR";
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "StorageError";
  }
}

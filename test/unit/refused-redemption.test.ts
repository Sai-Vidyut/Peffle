import { describe, expect, it, vi } from "vitest";
import { ApprovalRequiredError, getApprovalRedemption } from "../../src/core/index.js";
import { agent, memoryPeffle, testPolicy } from "../helpers.js";

const policy = testPolicy({
  actions: [{ id: "inv", match: { action: "send_invoice" }, effect: "require_approval" }],
});
const req = { agent, action: "send_invoice", amount: 25 };

async function requestApproval(peffle: ReturnType<typeof memoryPeffle>) {
  const err = await peffle.guard(req, () => "nope").catch((e: unknown) => e);
  return getApprovalRedemption(err as ApprovalRequiredError);
}

const refusals = (peffle: ReturnType<typeof memoryPeffle>) => peffle.query({ status: "denied" });

describe("refused approval redemption", () => {
  it("is logged without the token and without running the handler", async () => {
    const peffle = memoryPeffle(policy);
    const approval = await requestApproval(peffle);
    peffle.approve(approval.eventId);
    const fn = vi.fn();

    await expect(peffle.guard({ ...req, amount: 26 }, fn, { approval })).rejects.toThrow();

    expect(fn).not.toHaveBeenCalled();
    const logged = refusals(peffle);
    expect(logged).toHaveLength(1);
    expect(logged[0].ruleId).toBe("approval:approval_fingerprint_mismatch");
    expect(logged[0].metadata).toEqual({ approvalEventId: approval.eventId });
    expect(JSON.stringify(logged)).not.toContain(approval.token);
  });

  it("logs a replay and leaves the original event completed", async () => {
    const peffle = memoryPeffle(policy);
    const approval = await requestApproval(peffle);
    peffle.approve(approval.eventId);
    await peffle.guard(req, () => "ok", { approval });

    await expect(peffle.guard(req, () => "again", { approval })).rejects.toThrow();

    expect(refusals(peffle)).toHaveLength(1);
    expect(peffle.query({ status: "completed" })[0].id).toBe(approval.eventId);
  });
});

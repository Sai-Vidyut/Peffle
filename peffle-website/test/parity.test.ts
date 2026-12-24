import { createPeffle, getApprovalRedemption, type PolicyConfig } from "peffle";
import { describe, expect, it } from "vitest";
import { decide, POLICY, type Request } from "../src/engine/rules";

const agent = { agentId: "peffy" };
const open = () => createPeffle({ storagePath: ":memory:", policy: POLICY as PolicyConfig });
const small = (amount: number): Request => ({ action: "refund", resource: "small", amount });
const large = (amount: number): Request => ({ action: "refund", resource: "large", amount });

async function real(peffle: ReturnType<typeof open>, request: Request) {
  try {
    await peffle.guard({ agent, ...request }, () => {});
    return { outcome: "allow" };
  } catch (error) {
    const name = (error as Error).constructor.name;
    if (name === "ApprovalRequiredError") return { outcome: "require_approval", error };
    return { outcome: "deny" };
  }
}

describe("browser rules match the real peffle package", () => {
  it.each([
    small(400),
    large(1500),
    large(5000),
    { action: "lookup_order" },
    { action: "delete_account" },
  ])("single call %o", async (request) => {
    const peffle = open();
    expect((await real(peffle, request)).outcome).toBe(decide(request, 0).outcome);
    peffle.close();
  });

  it("agrees as the daily total builds up", async () => {
    const peffle = open();
    let spent = 0;
    for (const request of [small(450), small(450), small(450), small(450), small(450), small(200)]) {
      const expected = decide(request, spent).outcome;
      expect((await real(peffle, request)).outcome).toBe(expected);
      if (expected === "allow") spent += request.amount!;
    }
    peffle.close();
  });

  it("still applies the limit after an approval", async () => {
    const peffle = open();
    const first = await real(peffle, large(1500));
    await real(peffle, small(400));
    await real(peffle, small(400));
    const approval = getApprovalRedemption(first.error as never)!;
    peffle.approve(approval.eventId);
    await expect(peffle.guard({ agent, ...large(1500) }, () => {}, { approval })).rejects.toThrow(/Budget/);
    expect(decide(large(1500), 800, true)).toEqual({ outcome: "deny", rule: "daily-refunds" });
    peffle.close();
  });
});

import { describe, expect, it } from "vitest";
import { guardTool } from "../../src/mcp/adapter.js";
import { ApprovalFingerprintMismatchError, ApprovalRequiredError, getApprovalRedemption } from "../../src/core/errors.js";
import { memoryPeffle, testPolicy, agent } from "../helpers.js";

const approvalPolicy = () =>
  testPolicy({ actions: [{ id: "ap", match: { action: "send_email" }, effect: "require_approval" }] });

describe("approval binding", () => {
  it("core: an approval cannot be redeemed with a different approvalBinding", async () => {
    const p = memoryPeffle(approvalPolicy());
    const req = { agent, action: "send_email", approvalBinding: { to: "alice@example.com" } };
    let approval = { eventId: "", token: "" };
    try {
      await p.guard(req, () => "sent");
    } catch (e) {
      approval = getApprovalRedemption(e as ApprovalRequiredError);
    }
    p.approve(approval.eventId);
    await expect(
      p.guard({ ...req, approvalBinding: { to: "mallory@example.com" } }, () => "sent", { approval })
    ).rejects.toBeInstanceOf(ApprovalFingerprintMismatchError);
    await expect(p.guard(req, () => "sent", { approval })).resolves.toBe("sent");
    p.close();
  });

  it("core: key order in approvalBinding does not matter", async () => {
    const p = memoryPeffle(approvalPolicy());
    let approval = { eventId: "", token: "" };
    try {
      await p.guard({ agent, action: "send_email", approvalBinding: { a: 1, b: 2 } }, () => "x");
    } catch (e) {
      approval = getApprovalRedemption(e as ApprovalRequiredError);
    }
    p.approve(approval.eventId);
    await expect(
      p.guard({ agent, action: "send_email", approvalBinding: { b: 2, a: 1 } }, () => "x", { approval })
    ).resolves.toBe("x");
    p.close();
  });

  it("mcp: an approval for one recipient cannot send to another", async () => {
    const p = memoryPeffle(approvalPolicy());
    const sent: string[] = [];
    const tool = guardTool(
      async (args: { to: string; peffleApproval?: unknown }) => {
        sent.push(args.to);
        return { ok: true };
      },
      "send_email",
      { peffle: p, agentId: agent.agentId }
    );
    const first = (await tool({ to: "alice@example.com" })) as { eventId: string; redemptionHandle: string };
    p.approve(first.eventId);

    const swapped = await tool({ to: "mallory@example.com", peffleApproval: { handle: first.redemptionHandle } });
    expect(swapped).toMatchObject({ isError: true });
    expect(sent).toEqual([]);

    // The handle is single-use and a fingerprint mismatch is terminal, so the original
    // request needs a fresh approval rather than reusing the handle.
    const retry = await tool({ to: "alice@example.com", peffleApproval: { handle: first.redemptionHandle } });
    expect(retry).toMatchObject({ isError: true });
    expect(sent).toEqual([]);
    p.close();
  });

  it("mcp: the approved arguments redeem", async () => {
    const p = memoryPeffle(approvalPolicy());
    const tool = guardTool(async (args: { to: string }) => ({ sent: args.to }), "send_email", {
      peffle: p,
      agentId: agent.agentId,
    });
    const first = (await tool({ to: "alice@example.com" })) as { eventId: string; redemptionHandle: string };
    p.approve(first.eventId);
    const ok = await tool({ to: "alice@example.com", peffleApproval: { handle: first.redemptionHandle } } as never);
    expect(ok).toEqual({ sent: "alice@example.com" });
    p.close();
  });
});

import { describe, expect, it, vi } from "vitest";
import { PolicyDeniedError } from "../../src/core/index.js";
import { memoryPeffle, testPolicy, agent } from "../helpers.js";

describe("dry run with checkPolicy", () => {
  const policy = () =>
    testPolicy({
      budgets: [{ id: "daily", scope: "global", window: "daily", limit: 10 }],
    });

  it("writes no ledger events and does not count toward spend", async () => {
    const ra = memoryPeffle(policy());
    for (let i = 0; i < 5; i++) {
      expect(ra.checkPolicy({ agent, action: "charge_card", amount: 8 }).outcome).toBe("allow");
    }
    expect(ra.query({})).toHaveLength(0);

    const fn = vi.fn(() => "charged");
    await expect(ra.guard({ agent, action: "charge_card", amount: 8 }, fn)).resolves.toBe("charged");
    expect(fn).toHaveBeenCalledOnce();
    ra.close();
  });

  it("sees spend from real guarded calls", async () => {
    const ra = memoryPeffle(policy());
    await ra.guard({ agent, action: "charge_card", amount: 8 }, () => "ok");
    const d = ra.checkPolicy({ agent, action: "charge_card", amount: 5 });
    expect(d.outcome).toBe("deny");
    expect(ra.query({})).toHaveLength(1);
    ra.close();
  });
});

describe("allow list", () => {
  const allowList = () =>
    testPolicy({
      defaults: { onNoMatchingRule: "deny" },
      actions: [{ id: "allow-read", match: { action: "read_docs" }, effect: "allow" }],
    });

  it("allows only the listed action", () => {
    const ra = memoryPeffle(allowList());
    expect(ra.checkPolicy({ agent, action: "read_docs" }).outcome).toBe("allow");
    const d = ra.checkPolicy({ agent, action: "send_email" });
    expect(d).toMatchObject({ outcome: "deny", rule: "default" });
    ra.close();
  });

  it("guard refuses an unlisted action and never runs the handler", async () => {
    const ra = memoryPeffle(allowList());
    const fn = vi.fn(() => "sent");
    await expect(ra.guard({ agent, action: "send_email" }, fn)).rejects.toBeInstanceOf(
      PolicyDeniedError
    );
    expect(fn).not.toHaveBeenCalled();
    ra.close();
  });
});

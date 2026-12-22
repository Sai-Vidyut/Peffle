import { describe, expect, it } from "vitest";
import { guardTool } from "../../src/mcp/adapter.js";
import { AmountRequiredError } from "../../src/core/errors.js";
import { parsePolicyConfig } from "../../src/core/schema.js";
import { memoryPeffle, testPolicy, agent } from "../helpers.js";

const daily10 = [{ id: "daily", scope: "global" as const, window: "daily" as const, limit: 10 }];

describe("missing amount", () => {
  it("denies an amountless request when a budget applies", async () => {
    const p = memoryPeffle(testPolicy({ budgets: daily10 }));
    let ran = 0;
    await expect(p.guard({ agent, action: "charge_card" }, () => ran++)).rejects.toBeInstanceOf(
      AmountRequiredError
    );
    expect(ran).toBe(0);
    expect(p.query()[0]?.status).toBe("denied");
    p.close();
  });

  it("allows an amountless request when no budget applies", async () => {
    const p = memoryPeffle(
      testPolicy({ budgets: [{ ...daily10[0], match: { action: "charge_*" } }] })
    );
    await expect(p.guard({ agent, action: "read_file" }, () => "ok")).resolves.toBe("ok");
    await expect(p.guard({ agent, action: "charge_card" }, () => "ok")).rejects.toBeInstanceOf(
      AmountRequiredError
    );
    p.close();
  });

  it("treat_as_zero keeps the old behaviour", async () => {
    const p = memoryPeffle(
      testPolicy({ budgets: daily10, defaults: { onNoMatchingRule: "deny", onMissingAmount: "treat_as_zero" } })
    );
    await expect(p.guard({ agent, action: "charge_card" }, () => "ok")).resolves.toBe("ok");
    p.close();
  });

  it("schema accepts onMissingAmount and rejects unknown values", () => {
    const base = { version: 1, budgets: [], actions: [] };
    expect(() =>
      parsePolicyConfig({ ...base, defaults: { onNoMatchingRule: "deny", onMissingAmount: "deny" } })
    ).not.toThrow();
    expect(() =>
      parsePolicyConfig({ ...base, defaults: { onNoMatchingRule: "deny", onMissingAmount: "maybe" } })
    ).toThrow();
  });

  it("mcp: a tool whose cost is under another field name is blocked, not uncapped", async () => {
    const p = memoryPeffle(testPolicy({ budgets: daily10 }));
    let ran = 0;
    const tool = guardTool(
      async (_args: { price: number }) => {
        ran++;
        return { ok: true };
      },
      "charge",
      { peffle: p, agentId: agent.agentId }
    );
    const result = await tool({ price: 50 });
    expect(result).toMatchObject({ isError: true });
    expect(ran).toBe(0);
    p.close();
  });
});

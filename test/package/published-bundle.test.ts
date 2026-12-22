/**
 * Runs against the built package in dist/, the way npm users load it, so bundling
 * problems (for example `peffle` and `peffle/mcp` each carrying their own copy of the
 * error classes) show up here even when the src/ tests pass.
 */
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const esmCore = `${root}dist/core/index.js`;
const esmMcp = `${root}dist/mcp/index.js`;

if (!existsSync(esmCore)) {
  throw new Error("dist/ is missing: run `npm run build` before these tests");
}

const policy = {
  version: 1 as const,
  defaults: { onNoMatchingRule: "deny" as const },
  budgets: [
    { id: "daily", scope: "global" as const, window: "daily" as const, limit: 10, match: { action: "charge" } },
  ],
  actions: [
    { id: "charge", match: { action: "charge" }, effect: "allow" as const },
    { id: "email", match: { action: "send_email" }, effect: "require_approval" as const },
  ],
};

type Loaded = { core: any; mcp: any };

async function loadEsm(): Promise<Loaded> {
  return { core: await import(esmCore), mcp: await import(esmMcp) };
}

function loadCjs(): Loaded {
  const require = createRequire(import.meta.url);
  return { core: require(`${root}dist/core/index.cjs`), mcp: require(`${root}dist/mcp/index.cjs`) };
}

for (const [label, load] of [
  ["esm", loadEsm],
  ["cjs", async () => loadCjs()],
] as const) {
  describe(`published bundle (${label})`, () => {
    it("guardTool turns a budget error from core into an MCP error result", async () => {
      const { core, mcp } = await load();
      const p = core.createPeffle({ storagePath: ":memory:", policy });
      const tool = mcp.guardTool(async () => ({ ok: true }), "charge", { peffle: p, agentId: "bot" });
      await expect(tool({ amount: 8 })).resolves.toEqual({ ok: true });
      await expect(tool({ amount: 5 })).resolves.toMatchObject({ isError: true });
      p.close();
    });

    it("guardTool runs the approval flow end to end", async () => {
      const { core, mcp } = await load();
      const p = core.createPeffle({ storagePath: ":memory:", policy });
      const tool = mcp.guardTool(async (a: { to: string }) => ({ sent: a.to }), "send_email", {
        peffle: p,
        agentId: "bot",
      });
      const first = await tool({ to: "alice@example.com" });
      expect(first).toMatchObject({ isError: true, peffleApprovalRequired: true });
      p.approve(first.eventId);
      const done = await tool({ to: "alice@example.com", peffleApproval: { handle: first.redemptionHandle } });
      expect(done).toEqual({ sent: "alice@example.com" });
      p.close();
    });

    it("errors thrown by core are instances of the exported classes", async () => {
      const { core } = await load();
      const p = core.createPeffle({ storagePath: ":memory:", policy });
      await p.guard({ agent: { agentId: "bot" }, action: "charge", amount: 8 }, () => {});
      await expect(
        p.guard({ agent: { agentId: "bot" }, action: "charge", amount: 5 }, () => {})
      ).rejects.toBeInstanceOf(core.BudgetExceededError);
      p.close();
    });
  });
}

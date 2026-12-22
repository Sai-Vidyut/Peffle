import { describe, expect, it } from "vitest";
import { ConfigValidationError, parsePolicyConfig, parseVerifyCases, verifyPolicy } from "../../src/core/index.js";

const policy = (over: Record<string, unknown> = {}) =>
  parsePolicyConfig({
    version: 1,
    defaults: { onNoMatchingRule: "allow" },
    budgets: [{ id: "daily", scope: "global", window: "daily", limit: 500, match: { action: "charge_card" } }],
    actions: [{ id: "no-wire", match: { action: "wire" }, effect: "deny" }],
    ...over,
  });

const cases = parseVerifyCases([
  { action: "charge_card", amount: 1000, refusedBy: "daily" },
  { action: "wire", amount: 1, refusedBy: "no-wire" },
  { action: "charge_card", amount: 10, allowed: true },
]);

describe("verifyPolicy", () => {
  it("passes when every rule stops its call", () => {
    const r = verifyPolicy(policy(), cases);
    expect(r.results.map((x) => x.verdict)).toEqual(["KILLED", "KILLED", "OK"]);
    expect(r.unproven).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("fails when the cap is removed and the call is allowed", () => {
    const r = verifyPolicy(policy({ budgets: [] }), cases);
    expect(r.results[0]!.verdict).toBe("SURVIVED");
    expect(r.ok).toBe(false);
  });

  it("fails when default-deny refuses a call after the cap was removed", () => {
    const r = verifyPolicy(policy({ budgets: [], defaults: { onNoMatchingRule: "deny" } }), cases);
    expect(r.results[0]!.verdict).toBe("SURVIVED");
    expect(r.results[0]!.observed).toContain('"default"');
    expect(r.ok).toBe(false);
  });

  it("flags a control call that is refused as INERT", () => {
    const r = verifyPolicy(policy({ defaults: { onNoMatchingRule: "deny" }, actions: [] }), [
      { action: "charge_card", amount: 10, allowed: true },
    ]);
    expect(r.results[0]!.verdict).toBe("INERT");
    expect(r.ok).toBe(false);
  });

  it("reports rules no case names as unproven and fails", () => {
    const r = verifyPolicy(policy(), cases.slice(0, 1));
    expect(r.unproven).toEqual(["no-wire"]);
    expect(r.ok).toBe(false);
  });

  it("does not let one case's spend affect another", () => {
    const r = verifyPolicy(policy(), [
      { action: "charge_card", amount: 400, allowed: true },
      { action: "charge_card", amount: 400, allowed: true },
      { action: "charge_card", amount: 1000, refusedBy: "daily" },
      { action: "wire", refusedBy: "no-wire" },
    ]);
    expect(r.ok).toBe(true);
  });
});

describe("verifyPolicy input checks", () => {
  it("rejects contradictory cases passed straight to the SDK", () => {
    expect(() =>
      verifyPolicy(policy(), [{ action: "charge_card", amount: 10, allowed: true, refusedBy: "daily" }])
    ).toThrow(ConfigValidationError);
  });

  it("rejects duplicate and reserved rule IDs", () => {
    const dup = policy({ actions: [{ id: "daily", match: { action: "wire" }, effect: "deny" }] });
    expect(() => verifyPolicy(dup, cases)).toThrow(ConfigValidationError);
    const reserved = policy({
      budgets: [{ id: "default", scope: "global", window: "daily", limit: 5 }],
    });
    expect(() => verifyPolicy(reserved, cases)).toThrow(ConfigValidationError);
  });

  it("rejects negative and non-finite amounts", () => {
    expect(() => parseVerifyCases([{ action: "a", amount: -1, allowed: true }])).toThrow(ConfigValidationError);
    expect(() => parseVerifyCases([{ action: "a", amount: Infinity, allowed: true }])).toThrow(
      ConfigValidationError
    );
  });
});

describe("parseVerifyCases", () => {
  it("rejects unknown fields, empty lists and ambiguous expectations", () => {
    expect(() => parseVerifyCases([{ action: "a", refusedby: "x" }])).toThrow(ConfigValidationError);
    expect(() => parseVerifyCases([])).toThrow(ConfigValidationError);
    expect(() => parseVerifyCases([{ action: "a" }])).toThrow(ConfigValidationError);
    expect(() => parseVerifyCases([{ action: "a", refusedBy: "x", allowed: true }])).toThrow(
      ConfigValidationError
    );
  });
});

import { describe, expect, it } from "vitest";
import { newEventId } from "../../src/core/util.js";

describe("newEventId", () => {
  it("returns 26 Crockford base32 characters", () => {
    for (let i = 0; i < 100; i++) {
      expect(newEventId()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    }
  });
});

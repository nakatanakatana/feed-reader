import * as fc from "fast-check";
import { describe, it } from "vitest";

describe("PBT Self-check", () => {
  it("should verify addition commutativity", async () => {
    await fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        return a + b === b + a;
      }),
    );
  });
});

import { describe, expect, it } from "vitest";
import { takeConsoleMessages } from "./failOnConsole";

describe("failOnConsole", () => {
  it("records console.error and console.warn so the test fails", () => {
    console.error("Warning: %s", "broken");
    console.warn("deprecated");

    expect(takeConsoleMessages()).toEqual([
      "console.error: Warning: %s broken",
      "console.warn: deprecated",
    ]);
  });

  it("lets clientLogger lines and timing-dependent act() warnings through", () => {
    console.error("[client:error] thing.save.failed", { context: {} });
    console.error("An update to %s inside a test was not wrapped in act(...).", "Page");

    expect(takeConsoleMessages()).toEqual([]);
  });
});

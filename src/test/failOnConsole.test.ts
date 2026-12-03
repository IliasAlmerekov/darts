import { describe, expect, it } from "vitest";
import { failOnLoggedConsole } from "./failOnConsole";

describe("failOnConsole", () => {
  it("fails on console.error and console.warn, naming each line", () => {
    console.error("Warning: %s", "broken");
    console.warn("deprecated");

    expect(() => {
      failOnLoggedConsole();
    }).toThrow(/console\.error: Warning: %s broken\nconsole\.warn: deprecated$/);
    expect(() => {
      failOnLoggedConsole();
    }).not.toThrow();
  });

  it("lets clientLogger lines and timing-dependent act() warnings through", () => {
    console.error("[client:error] thing.save.failed", { context: {} });
    console.error("An update to %s inside a test was not wrapped in act(...).", "Page");

    expect(() => {
      failOnLoggedConsole();
    }).not.toThrow();
  });
});

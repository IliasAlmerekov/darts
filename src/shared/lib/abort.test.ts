import { describe, expect, it } from "vitest";
import { isAborted } from "./abort";

describe("isAborted", () => {
  it("reads the current state of the signal", () => {
    const controller = new AbortController();

    expect(isAborted(controller.signal)).toBe(false);

    controller.abort();

    expect(isAborted(controller.signal)).toBe(true);
  });
});

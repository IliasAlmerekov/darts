// Vitest setup file: a test that writes to console.error or console.warn fails.
// React and React Router report key warnings, unmatched routes, a missing HydrateFallback and
// render errors there, and a passing test should not hide them. Every line still prints.
//
// Two kinds of line do not fail the test:
// - clientLogger lines ("[client:error] ..."): the app's own logging, which testing.md
//   asserts through a clientLogger spy.
// - "not wrapped in act(...)": React logs it when an update lands after the test body and
//   before the unmount. Whether it does depends on CPU load, so failing on it made the suite
//   flaky.
//
// A test that expects a console call replaces the method with
// vi.spyOn(console, "error").mockImplementation(() => {}). A spy without a mock
// implementation calls through to this wrapper, and the test still fails.
import { afterAll, afterEach } from "vitest";

const loggedMessages: Array<string> = [];

function recordConsole(method: "error" | "warn"): void {
  const print = console[method];

  console[method] = (...args: Parameters<typeof console.error>) => {
    print(...args);

    const first = String(args[0]);

    if (first.startsWith("[client:") || first.includes("not wrapped in act(")) {
      return;
    }

    loggedMessages.push(`console.${method}: ${args.map(String).join(" ")}`);
  };
}

recordConsole("error");

recordConsole("warn");

/** Throws when console.error or console.warn recorded a line since the last check. */
export function failOnLoggedConsole(): void {
  const messages = loggedMessages.splice(0);

  if (messages.length === 0) {
    return;
  }

  throw new Error(
    `The test logged to the console. Fix the cause, or mock the console method and assert the call:\n${messages.join("\n")}`,
  );
}

afterEach(failOnLoggedConsole);

// A line logged after the last afterEach of a file, by a late timer or an afterAll, fails the file.
afterAll(failOnLoggedConsole);

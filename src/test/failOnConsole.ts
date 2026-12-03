// Vitest setup file: a test that writes to console.error or console.warn fails.
// React and React Router report key warnings, unmatched routes, a missing HydrateFallback and
// render errors there, and a passing test should not hide them.
//
// Two kinds of line still print but do not fail the test:
// - clientLogger lines ("[client:error] ..."): the app's own logging, which testing.md
//   asserts through a clientLogger spy.
// - "not wrapped in act(...)": React logs it when an update lands after the test body and
//   before the unmount. Whether it does depends on CPU load, so failing on it made the suite
//   flaky.
//
// A test that expects a console call replaces the method with vi.spyOn(console, "error"),
// so these wrappers do not see its calls.
import { afterEach } from "vitest";

const loggedMessages: string[] = [];

function recordConsole(method: "error" | "warn"): void {
  const print = console[method];

  console[method] = (...args: Parameters<typeof console.error>) => {
    const first = String(args[0]);

    if (first.startsWith("[client:") || first.includes("not wrapped in act(")) {
      print(...args);

      return;
    }

    loggedMessages.push(`console.${method}: ${args.map(String).join(" ")}`);
  };
}

recordConsole("error");

recordConsole("warn");

/** Returns the console messages recorded since the last call and forgets them. */
export function takeConsoleMessages(): string[] {
  return loggedMessages.splice(0);
}

afterEach(() => {
  const messages = takeConsoleMessages();

  if (messages.length === 0) {
    return;
  }

  throw new Error(
    `The test logged to the console. Fix the cause, or spy on the console method and assert the call:\n${messages.join("\n")}`,
  );
});

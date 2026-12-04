import type { ClientLogDetails, ClientLogger } from "@/shared/services/browser/clientLogger";

type GlobalErrorTarget = Pick<Window, "addEventListener">;

interface ErrorLocation {
  filename?: string;
  lineno?: number;
  colno?: number;
}

// A script from another origin without CORS reports only this message, with no error
// object, file or line, so the entry would say nothing.
const OPAQUE_SCRIPT_ERROR = "Script error.";

function errorLocation(event: ErrorEvent): ErrorLocation {
  const location: ErrorLocation = {};

  if (event.filename !== "") {
    location.filename = event.filename;
  }

  if (event.lineno !== 0) {
    location.lineno = event.lineno;
  }

  if (event.colno !== 0) {
    location.colno = event.colno;
  }

  return location;
}

function logWindowError(logger: ClientLogger, event: Event): void {
  // A failed image or script fires a plain `Event`; only runtime errors are `ErrorEvent`s.
  if (!(event instanceof ErrorEvent)) {
    return;
  }

  // lib.dom types ErrorEvent.error as `any`; it is whatever value was thrown.
  const error: unknown = event.error;
  const hasError = error !== undefined && error !== null;
  const location = errorLocation(event);
  const hasLocation = Object.keys(location).length > 0;

  if (
    !hasError &&
    (event.message === "" || (event.message === OPAQUE_SCRIPT_ERROR && !hasLocation))
  ) {
    return;
  }

  const details: ClientLogDetails = {
    error: hasError ? error : event.message,
  };

  if (hasLocation) {
    details.context = location;
  }

  logger.error("window.error", details);
}

/**
 * Logs uncaught runtime errors and unhandled promise rejections. Call it once at app start;
 * React render errors reach the logger through `createRootErrorOptions` instead.
 */
export function registerGlobalErrorHandlers(target: GlobalErrorTarget, logger: ClientLogger): void {
  target.addEventListener("error", (event) => {
    logWindowError(logger, event);
  });

  target.addEventListener("unhandledrejection", (event) => {
    // lib.dom types PromiseRejectionEvent.reason as `any`; it is the rejection value.
    const reason: unknown = event.reason;

    logger.error("window.unhandledrejection", { error: reason });
  });
}

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import { registerGlobalErrorHandlers } from "./app/globalErrorHandlers";
import { registerPreloadErrorRecovery } from "./app/preloadErrorRecovery";
import { createRootErrorOptions } from "./app/rootErrorOptions";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import "@/app/styles/index.css";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("index.html has no #root element");
}

registerGlobalErrorHandlers(window, clientLogger);

registerPreloadErrorRecovery(window, {
  reload: () => {
    window.location.reload();
  },
  getStorage: () => window.sessionStorage,
  logger: clientLogger,
});

function registerProductionServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) {
    return;
  }

  void navigator.serviceWorker.register("/sw.js").catch((cause: unknown) => {
    clientLogger.error("pwa.sw-register.failed", { error: cause });
  });
}

registerProductionServiceWorker();

const root = ReactDOM.createRoot(rootElement, createRootErrorOptions(clientLogger));

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

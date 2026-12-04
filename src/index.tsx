import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import { registerGlobalErrorHandlers } from "./app/globalErrorHandlers";
import { createRootErrorOptions } from "./app/rootErrorOptions";
import { clientLogger } from "@/shared/services/browser/clientLogger";
import "@/app/styles/index.css";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("index.html has no #root element");
}

registerGlobalErrorHandlers(window, clientLogger);

const root = ReactDOM.createRoot(rootElement, createRootErrorOptions(clientLogger));

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

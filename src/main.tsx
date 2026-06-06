import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import App from "./App";
import { CaptureOverlay } from "./screens/CaptureOverlay";
import { isCaptureWindow } from "./lib/backend";
import "./design.css";
import "./shell.css";
import "./overlay.css";

// Surface any startup failure into the window instead of a blank white screen.
function showFatal(msg: string) {
  // Mirror the error to the backend so it's visible in stderr (diagnostic).
  invoke("report_js_error", { message: msg }).catch(() => {});
  const root = document.getElementById("root");
  if (root) {
    root.innerHTML =
      '<pre style="white-space:pre-wrap;padding:16px;margin:0;height:100%;overflow:auto;' +
      'font:12px/1.5 ui-monospace,Menlo,monospace;color:#ff8a8a;background:#15171c">' +
      "SnipAuth failed to start:\n\n" +
      msg.replace(/</g, "&lt;") +
      "</pre>";
  }
}
function describe(err: unknown, fallback?: string): string {
  if (err && typeof err === "object") {
    const e = err as { message?: string; stack?: string };
    return (e.message ?? fallback ?? String(err)) + (e.stack ? "\n\n" + e.stack : "");
  }
  return String(err ?? fallback ?? "unknown error");
}
window.addEventListener("error", (e) => showFatal(describe(e.error, e.message)));
window.addEventListener("unhandledrejection", (e) =>
  showFatal("Unhandled rejection: " + describe(e.reason)),
);

try {
  const capture = isCaptureWindow();
  if (capture) document.documentElement.dataset.capture = "true";

  createRoot(document.getElementById("root")!).render(
    <StrictMode>{capture ? <CaptureOverlay /> : <App />}</StrictMode>,
  );
} catch (err) {
  showFatal(describe(err));
}

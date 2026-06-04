import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { CaptureOverlay } from "./screens/CaptureOverlay";
import { isCaptureWindow } from "./lib/backend";
import "./design.css";
import "./shell.css";
import "./overlay.css";

const capture = isCaptureWindow();
if (capture) document.documentElement.dataset.capture = "true";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{capture ? <CaptureOverlay /> : <App />}</StrictMode>,
);

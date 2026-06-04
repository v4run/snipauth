/* CaptureOverlay.tsx — the REAL screen-region capture surface.
 *
 * Rendered only inside the transparent "capture" window. The user drags a
 * rectangle; on release we convert CSS coordinates to physical screen pixels
 * (window origin + scale factor) and hand them to submit_capture, which grabs
 * that region, decodes the QR, and adds the entry. */

import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { backend } from "../lib/backend";
import { Icon } from "../lib/Icon";

type Phase = "idle" | "drag" | "busy" | "error";
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_SIZE = 8; // ignore tiny drags / stray clicks (CSS px)

export function CaptureOverlay() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [error, setError] = useState<string>("");
  const [frozenBg, setFrozenBg] = useState<string>(""); // data URL in frozen mode
  const start = useRef<{ x: number; y: number } | null>(null);

  // Window geometry needed to map CSS px -> physical screen px.
  const geom = useRef({ scale: 1, originX: 0, originY: 0 });
  useEffect(() => {
    const win = getCurrentWindow();
    Promise.all([win.scaleFactor(), win.innerPosition()])
      .then(([scale, pos]) => {
        geom.current = { scale, originX: pos.x, originY: pos.y };
      })
      .catch((e) => console.error("overlay geometry failed", e));
    // Frozen mode: paint the still screenshot of this monitor as the background.
    backend
      .frozenShot()
      .then((url) => url && setFrozenBg(url))
      .catch((e) => console.error("frozen shot failed", e));
  }, []);

  // Esc cancels and restores the main window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") backend.cancelCapture().catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (phase === "busy") return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
    setError("");
    setRect({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
    setPhase("drag");
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (phase !== "drag" || !start.current) return;
    const s = start.current;
    setRect({
      x: Math.min(s.x, e.clientX),
      y: Math.min(s.y, e.clientY),
      w: Math.abs(e.clientX - s.x),
      h: Math.abs(e.clientY - s.y),
    });
  };

  const onPointerUp = () => {
    if (phase !== "drag") return;
    if (rect.w < MIN_SIZE || rect.h < MIN_SIZE) {
      setPhase("idle");
      return;
    }
    const { scale, originX, originY } = geom.current;
    const phys = {
      x: Math.round(originX + rect.x * scale),
      y: Math.round(originY + rect.y * scale),
      w: Math.round(rect.w * scale),
      h: Math.round(rect.h * scale),
    };
    setPhase("busy");
    backend
      .submitCapture(phys.x, phys.y, phys.w, phys.h)
      .then(() => {
        // success: the backend closes this window for us.
      })
      .catch((err: unknown) => {
        setError(typeof err === "string" ? err : "No QR code found in selection — try again.");
        setPhase("error");
      });
  };

  const selStyle = { left: rect.x, top: rect.y, width: rect.w, height: rect.h } as const;

  return (
    <div
      className="capture-root"
      style={
        frozenBg
          ? {
              backgroundImage: `url(${frozenBg})`,
              backgroundSize: "cover",
              backgroundPosition: "center",
            }
          : undefined
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        backend.cancelCapture().catch(() => {});
      }}
    >
      {(phase === "idle" || phase === "error") && <div className="full-dim" />}

      {(phase === "drag" || phase === "busy") && (
        <div className="sel" style={selStyle}>
          <span className="dims">
            {Math.round(rect.w)} × {Math.round(rect.h)}
          </span>
          <span className="corner c-tl" />
          <span className="corner c-tr" />
          <span className="corner c-bl" />
          <span className="corner c-br" />
        </div>
      )}

      {phase === "busy" && (
        <div className="cap-busy">
          <span className="spin" /> Decoding…
        </div>
      )}

      {phase === "error" && (
        <div className="cap-toast err">
          <div className="ic">
            <Icon name="x" size={20} />
          </div>
          <div>
            <div className="tt">No QR code found</div>
            <div className="ds">{error}</div>
          </div>
          <button className="retry" onClick={() => setPhase("idle")}>
            Retry
          </button>
        </div>
      )}

      <div className="cap-hint">
        Drag to select a QR code
        <span className="sep" />
        <span className="kbd">Esc</span> to cancel
      </div>
    </div>
  );
}

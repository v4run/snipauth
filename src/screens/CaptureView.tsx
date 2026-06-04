/* CaptureView.tsx — fullscreen screen-region capture overlay (select/success/error). */

import type { ReactNode } from "react";
import { Icon } from "../lib/Icon";

export type CaptureState = "select" | "success" | "error";

// deterministic QR-ish matrix (21x21) with three finder patterns
function qrMatrix(): boolean[][] {
  const N = 21;
  const m: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false));
  const finder = (r: number, c: number) => {
    for (let i = -1; i <= 7; i++)
      for (let j = -1; j <= 7; j++) {
        const rr = r + i;
        const cc = c + j;
        if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
        const onBorder = i === 0 || i === 6 || j === 0 || j === 6;
        const core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
        m[rr][cc] = i >= 0 && i <= 6 && j >= 0 && j <= 6 && (onBorder || core);
      }
  };
  finder(0, 0);
  finder(0, 14);
  finder(14, 0);
  let h = 9301;
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const inFinder = (r < 8 && c < 8) || (r < 8 && c > 12) || (r > 12 && c < 8);
      if (inFinder) continue;
      h = (h * 233 + r * 31 + c * 7 + 49297) % 233280;
      m[r][c] = h % 100 < 48;
    }
  return m;
}
const QR = qrMatrix();

export function QrGrid({ size = 132 }: { size?: number }) {
  return (
    <div className="qr" style={{ width: size, height: size }}>
      {QR.flatMap((row, r) =>
        row.map((on, c) => <i key={r + "-" + c} className={on ? "" : "o"} />),
      )}
    </div>
  );
}

function DesktopScene({ children, dimAll }: { children?: ReactNode; dimAll?: boolean }) {
  return (
    <div className="sa-desktop">
      <div className="sa-wallpaper" />
      <div className="dt-window" style={{ width: 360, height: 300, top: 96, left: 110 }}>
        <div className="dt-bar">
          <i className="x1" />
          <i className="x2" />
          <i className="x3" />
          <span>github.com/settings/security</span>
        </div>
        <div className="dt-body">
          <div style={{ fontSize: 14, fontWeight: 700, color: "#1f2530" }}>
            Set up authenticator app
          </div>
          <div style={{ fontSize: 11.5, color: "#6a7280", margin: "4px 0 16px", lineHeight: 1.5 }}>
            Scan this QR code with your authenticator.
          </div>
          <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
            <div
              style={{
                padding: 8,
                background: "#fff",
                borderRadius: 8,
                border: "1px solid #e6e8ec",
              }}
            >
              <QrGrid size={120} />
            </div>
            <div style={{ fontSize: 11, color: "#6a7280", lineHeight: 1.7 }}>
              <div style={{ fontWeight: 700, color: "#1f2530", marginBottom: 4 }}>Can’t scan?</div>
              <div style={{ fontFamily: "var(--font-mono)", color: "#3b7bf0", fontSize: 10.5 }}>
                JBSW Y3DP
                <br />
                EHPK 3PXP
              </div>
            </div>
          </div>
        </div>
      </div>
      <div
        className="dt-window"
        style={{ width: 280, height: 180, top: 250, left: 540, opacity: 0.96 }}
      >
        <div className="dt-bar">
          <i className="x1" />
          <i className="x2" />
          <i className="x3" />
          <span>Notes</span>
        </div>
        <div className="dt-body" style={{ fontSize: 11, color: "#8a9099" }}>
          <div
            style={{
              height: 8,
              width: "70%",
              background: "#eceef1",
              borderRadius: 4,
              marginBottom: 9,
            }}
          />
          <div
            style={{
              height: 8,
              width: "90%",
              background: "#eceef1",
              borderRadius: 4,
              marginBottom: 9,
            }}
          />
          <div style={{ height: 8, width: "55%", background: "#eceef1", borderRadius: 4 }} />
        </div>
      </div>
      {dimAll && <div className="sa-dim" />}
      {children}
    </div>
  );
}

function Corners() {
  return (
    <>
      <span className="corner c-tl" />
      <span className="corner c-tr" />
      <span className="corner c-bl" />
      <span className="corner c-br" />
    </>
  );
}

export function CaptureView({
  state = "select",
  onRetry,
  onDone,
}: {
  state?: CaptureState;
  onRetry?: () => void;
  onDone?: () => void;
}) {
  if (state === "success") {
    return (
      <DesktopScene dimAll>
        <div className="sel" style={{ top: 150, left: 128, width: 152, height: 152 }}>
          <span className="dims">152 × 152 · QR found</span>
          <Corners />
        </div>
        <div
          className="cap-toast ok"
          onClick={onDone}
          style={{ cursor: onDone ? "pointer" : undefined }}
        >
          <div className="ic">
            <Icon name="check" size={20} />
          </div>
          <div>
            <div className="tt">Added GitHub</div>
            <div className="ds">
              <b>varun@gmail.com</b> · code ready to copy
            </div>
          </div>
        </div>
      </DesktopScene>
    );
  }
  if (state === "error") {
    return (
      <DesktopScene dimAll>
        <div className="sel" style={{ top: 256, left: 548, width: 264, height: 150 }}>
          <span className="dims">264 × 150</span>
          <Corners />
        </div>
        <div className="cap-toast err">
          <div className="ic">
            <Icon name="x" size={20} />
          </div>
          <div>
            <div className="tt">No QR code found</div>
            <div className="ds">Nothing decodable in that selection — try again.</div>
          </div>
          <button className="retry" onClick={onRetry}>
            Retry
          </button>
        </div>
        <div className="cap-hint">
          Drag to select a QR code
          <span className="sep" />
          <span className="kbd">Esc</span> to cancel
        </div>
      </DesktopScene>
    );
  }
  return (
    <DesktopScene dimAll>
      <div className="sel" style={{ top: 132, left: 116, width: 184, height: 196 }}>
        <span className="dims">184 × 196</span>
        <Corners />
      </div>
      <div className="cap-hint">
        Drag to select a QR code
        <span className="sep" />
        <span className="kbd">Esc</span> to cancel
      </div>
    </DesktopScene>
  );
}

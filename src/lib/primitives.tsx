/* primitives.tsx — Badge monogram, circular Ring, MiniRing, and CodeText. */

import { Fragment } from "react";
import { badgeColor } from "./data";

// Split "428913" -> "428" <sp/> "913" with a styled spacer for code rendering.
export function CodeText({ value, splitClass = "sp" }: { value: string; splitClass?: string }) {
  const a = value.replace(/\s/g, "");
  return (
    <Fragment>
      {a.slice(0, 3)}
      <span className={splitClass} />
      {a.slice(3)}
    </Fragment>
  );
}

export function Badge({ issuer, className }: { issuer: string; className?: string }) {
  // Issuer can be empty (an otpauth URI may omit it) — never index into "".
  const initial = (issuer?.trim()?.charAt(0) || "?").toUpperCase();
  return (
    <div className={"badge " + (className || "")} style={{ background: badgeColor(issuer) }}>
      {initial}
    </div>
  );
}

export function Ring({
  frac,
  remaining,
  size = 30,
  stroke = 3,
  showNum = true,
}: {
  frac: number;
  remaining: number;
  size?: number;
  stroke?: number;
  showNum?: boolean;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const warn = remaining <= 5;
  return (
    <div className={"ring" + (warn ? " warn" : "")} style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle
          className="track"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
        />
        <circle
          className="prog"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      {showNum && <span className="num">{remaining}</span>}
    </div>
  );
}

export function MiniRing({ frac, remaining }: { frac: number; remaining: number }) {
  const size = 22;
  const stroke = 2.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const warn = remaining <= 5;
  return (
    <div className={"ring mini-ring" + (warn ? " warn" : "")} style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle
          className="track"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
        />
        <circle
          className="prog"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
    </div>
  );
}

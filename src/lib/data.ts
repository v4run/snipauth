/* data.ts — shared types, mock TOTP clock, and sample vault.
 *
 * NOTE: codeFor() is a deterministic pseudo-TOTP for the UI demo only — it is
 * NOT RFC 6238. The real implementation generates codes in the Rust backend
 * from the stored secret. The frontend shape (code/display/remaining/frac)
 * stays the same, so swapping in real values is a drop-in change. */

import { useEffect, useState } from "react";

export const PERIOD = 30;

export type Algorithm = "SHA1" | "SHA256" | "SHA512";

export interface Entry {
  id: string;
  issuer: string;
  account: string;
  algo: Algorithm;
  digits: number;
  period: number;
  secret: string;
  /** stable seed for the deterministic demo code generator */
  seed: string;
}

export interface Totp {
  code: string;
  display: string;
  remaining: number;
  frac: number;
}

// Deterministic pseudo-TOTP: changes every 30s window, stable per seed.
export function codeFor(seed: string, counter: number): string {
  let h = 2166136261 >>> 0;
  const s = seed + "|" + counter;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return String(h % 1000000).padStart(6, "0");
}

// A shared clock that ticks ~4x/sec so rings animate but cost stays low.
export function useClock(): number {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(id);
  }, []);
  return Date.now();
}

// Returns { code, display, remaining, frac } for an entry at time `now`.
export function totp(seed: string, now: number, period = PERIOD, fixedRemaining?: number): Totp {
  const counter = Math.floor(now / 1000 / period);
  const code = codeFor(seed, counter);
  const display = code.slice(0, 3) + " " + code.slice(3);
  const remaining =
    fixedRemaining != null ? fixedRemaining : period - Math.floor((now / 1000) % period);
  return { code, display, remaining, frac: remaining / period };
}

// ---- Issuer monogram badge colors ----
const BADGE_BG: Record<string, string> = {
  GitHub: "#2b3137",
  Google: "#4285f4",
  AWS: "#ff9900",
  Stripe: "#635bff",
  Cloudflare: "#f6821f",
  Figma: "#a259ff",
  Discord: "#5865f2",
  Notion: "#2f2f2f",
  Vercel: "#111111",
  Proton: "#6d4aff",
  Dropbox: "#0061ff",
  GitLab: "#fc6d26",
  Twitch: "#9146ff",
  Coinbase: "#1652f0",
};
export function badgeColor(issuer: string): string {
  return BADGE_BG[issuer] || "#4f8cff";
}

// ---- Sample vault ----
export const ENTRIES: Entry[] = [
  {
    id: "gh",
    issuer: "GitHub",
    account: "varun@gmail.com",
    algo: "SHA1",
    digits: 6,
    period: 30,
    secret: "JBSWY3DPEHPK3PXP",
    seed: "github-varun",
  },
  {
    id: "goog",
    issuer: "Google",
    account: "varun.k@gmail.com",
    algo: "SHA1",
    digits: 6,
    period: 30,
    secret: "KRSXG5CTMVRXEZLU",
    seed: "google-vk",
  },
  {
    id: "aws",
    issuer: "AWS",
    account: "iam/varun-admin",
    algo: "SHA1",
    digits: 6,
    period: 30,
    secret: "MFRGGZDFMZTWQ2LK",
    seed: "aws-iam",
  },
  {
    id: "stripe",
    issuer: "Stripe",
    account: "acct_1Q8v… dashboard",
    algo: "SHA256",
    digits: 6,
    period: 30,
    secret: "ONSWG4TFOQYTEMZU",
    seed: "stripe-dash",
  },
  {
    id: "cf",
    issuer: "Cloudflare",
    account: "varun@snipauth.dev",
    algo: "SHA1",
    digits: 6,
    period: 30,
    secret: "GEZDGNBVGY3TQOJQ",
    seed: "cf-team",
  },
  {
    id: "figma",
    issuer: "Figma",
    account: "design@studio",
    algo: "SHA1",
    digits: 6,
    period: 30,
    secret: "NBSWY3DPO5XXE3DE",
    seed: "figma-design",
  },
  {
    id: "discord",
    issuer: "Discord",
    account: "varun#4417",
    algo: "SHA1",
    digits: 6,
    period: 30,
    secret: "PEHPK3PXPJBSWY3D",
    seed: "discord-v",
  },
  {
    id: "proton",
    issuer: "Proton",
    account: "varun@proton.me",
    algo: "SHA512",
    digits: 6,
    period: 30,
    secret: "Y3DPEHPK3PXPONSW",
    seed: "proton-mail",
  },
];

export type Theme = "dark" | "light";

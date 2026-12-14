/* backend.ts — typed client over the Tauri IPC commands.
 *
 * In a plain browser (design preview) there is no Tauri runtime, so callers
 * should branch on isTauri() and fall back to the mock data in data.ts. */

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Algorithm } from "./data";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Entry as returned by the Rust vault (mirrors commands::EntryDto). */
export interface BackendEntry {
  id: string;
  issuer: string;
  account: string;
  secret: string;
  algorithm: Algorithm;
  digits: number;
  period: number;
  favorite: boolean;
}

/** Live code for an entry (mirrors commands::CodeDto). */
export interface CodeDto {
  id: string;
  code: string;
  display: string;
  remaining: number;
  frac: number;
}

export interface ParsedDto {
  issuer: string;
  account: string;
  secret: string;
  algorithm: Algorithm;
  digits: number;
  period: number;
}

export interface Settings {
  captureMode: "live" | "frozen";
  clipboardAutoClear: boolean;
  clipboardClearSecs: number;
  hotkey: string;
  theme: "dark" | "light" | "system";
  startInTray: boolean;
}

export const backend = {
  listEntries: () => invoke<BackendEntry[]>("list_entries"),
  addOtpauth: (uri: string) => invoke<BackendEntry>("add_otpauth", { uri }),
  addManual: (e: {
    issuer: string;
    account: string;
    secret: string;
    algorithm: Algorithm;
    digits: number;
    period: number;
  }) => invoke<BackendEntry>("add_manual", e),
  deleteEntry: (id: string) => invoke<void>("delete_entry", { id }),
  updateLabels: (id: string, issuer: string, account: string) =>
    invoke<BackendEntry>("update_labels", { id, issuer, account }),
  setFavorite: (id: string, favorite: boolean) =>
    invoke<BackendEntry>("set_favorite", { id, favorite }),
  reorderEntries: (ids: string[]) => invoke<void>("reorder_entries", { ids }),
  generateCode: (id: string) => invoke<CodeDto>("generate_code", { id }),
  generateAll: () => invoke<CodeDto[]>("generate_all"),
  decodeUri: (uri: string) => invoke<ParsedDto>("decode_uri", { uri }),
  captureQr: (x: number, y: number, width: number, height: number) =>
    invoke<BackendEntry>("capture_qr", { x, y, width, height }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),

  // Clipboard with optional auto-clear (handled in Rust).
  copyCode: (text: string) => invoke<void>("copy_code", { text }),

  // Capture overlay lifecycle.
  startCapture: () => invoke<void>("start_capture"),
  cancelCapture: () => invoke<void>("cancel_capture"),
  frozenShot: () => invoke<string>("frozen_shot"),
  submitCapture: (x: number, y: number, width: number, height: number) =>
    invoke<BackendEntry>("submit_capture", { x, y, width, height }),
};

export const DEFAULT_SETTINGS: Settings = {
  captureMode: "live",
  clipboardAutoClear: true,
  clipboardClearSecs: 30,
  hotkey: "⌘⇧9",
  theme: "system",
  startInTray: false,
};

/** True when this webview is the fullscreen capture overlay window. */
export function isCaptureWindow(): boolean {
  if (!isTauri()) return false;
  try {
    return getCurrentWindow().label.startsWith("capture-");
  } catch {
    return false;
  }
}

/* runtime.ts — single data source for the screens.
 *
 * useVault() returns the entry list plus a codeOf(id) accessor and mutation
 * actions. Under Tauri it talks to the Rust vault (real RFC 6238 codes from
 * encrypted secrets); in a plain browser it serves the deterministic mock so
 * the design preview keeps working with no backend. */

import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Algorithm } from "./data";
import { ENTRIES, totp, useClock } from "./data";
import { backend, isTauri, type BackendEntry } from "./backend";

export interface UiEntry {
  id: string;
  issuer: string;
  account: string;
  secret: string;
  algorithm: Algorithm;
  digits: number;
  period: number;
  /** Pinned to the menu bar. */
  favorite: boolean;
}

export interface UiCode {
  code: string;
  display: string;
  remaining: number;
  frac: number;
}

export interface VaultApi {
  live: boolean;
  entries: UiEntry[];
  codeOf: (id: string) => UiCode;
  addUri: (uri: string) => Promise<void>;
  addManual: (e: Omit<UiEntry, "favorite">) => Promise<void>;
  remove: (id: string) => Promise<void>;
  updateLabels: (id: string, issuer: string, account: string) => Promise<void>;
  /** Persist a new top-to-bottom order of entry ids. */
  reorder: (ids: string[]) => Promise<void>;
  setFavorite: (id: string, favorite: boolean) => Promise<void>;
  refresh: () => void;
}

const EMPTY_CODE: UiCode = { code: "------", display: "--- ---", remaining: 0, frac: 0 };

// Mock seeds keyed by id (browser preview only).
const SEED: Record<string, string> = Object.fromEntries(ENTRIES.map((e) => [e.id, e.seed]));
const MOCK_ENTRIES: UiEntry[] = ENTRIES.map((e) => ({
  id: e.id,
  issuer: e.issuer,
  account: e.account,
  secret: e.secret,
  algorithm: e.algo,
  digits: e.digits,
  period: e.period,
  favorite: e.id === "gh" || e.id === "aws", // preview: a couple pinned
}));

function toUi(e: BackendEntry): UiEntry {
  return {
    id: e.id,
    issuer: e.issuer,
    account: e.account,
    secret: e.secret,
    algorithm: e.algorithm,
    digits: e.digits,
    period: e.period,
    favorite: e.favorite,
  };
}

export function useVault(): VaultApi {
  const live = isTauri();
  const now = useClock();

  // --- mock (browser) path ---------------------------------------------------
  const [mockEntries, setMockEntries] = useState<UiEntry[]>(MOCK_ENTRIES);

  // --- live (Tauri) path -----------------------------------------------------
  const [liveEntries, setLiveEntries] = useState<UiEntry[]>([]);
  const codesRef = useRef<Map<string, UiCode>>(new Map());
  const [, force] = useState(0);

  const refresh = useCallback(() => {
    if (!live) return;
    backend
      .listEntries()
      .then((list) => setLiveEntries(list.map(toUi)))
      .catch((e) => console.error("listEntries failed", e));
  }, [live]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // The capture overlay emits "vault-changed" after adding an entry.
  useEffect(() => {
    if (!live) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen("vault-changed", () => refresh())
      .then((un) => {
        if (cancelled) un();
        else unlisten = un;
      })
      .catch((e) => console.error("event listen failed", e));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [live, refresh]);

  // Poll real codes once a second; CSS transitions smooth the ring/bar.
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const pull = () =>
      backend
        .generateAll()
        .then((codes) => {
          if (cancelled) return;
          const map = new Map<string, UiCode>();
          for (const c of codes) {
            map.set(c.id, {
              code: c.code,
              display: c.display,
              remaining: c.remaining,
              frac: c.frac,
            });
          }
          codesRef.current = map;
          force((n) => n + 1);
        })
        .catch((e) => console.error("generateAll failed", e));
    pull();
    const id = setInterval(pull, 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [live, liveEntries.length]);

  const codeOf = useCallback(
    (id: string): UiCode => {
      if (live) return codesRef.current.get(id) ?? EMPTY_CODE;
      const seed = SEED[id];
      if (!seed) return EMPTY_CODE;
      const entry = MOCK_ENTRIES.find((e) => e.id === id);
      const t = totp(seed, now, entry?.period ?? 30);
      return { code: t.code, display: t.display, remaining: t.remaining, frac: t.frac };
    },
    [live, now],
  );

  const addUri = useCallback(
    async (uri: string) => {
      if (live) {
        await backend.addOtpauth(uri);
        refresh();
      }
    },
    [live, refresh],
  );

  const addManual = useCallback(
    async (e: Omit<UiEntry, "favorite">) => {
      if (live) {
        await backend.addManual({
          issuer: e.issuer,
          account: e.account,
          secret: e.secret,
          algorithm: e.algorithm,
          digits: e.digits,
          period: e.period,
        });
        refresh();
      }
    },
    [live, refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      if (live) {
        await backend.deleteEntry(id);
        refresh();
      } else {
        setMockEntries((list) => list.filter((e) => e.id !== id));
      }
    },
    [live],
  );

  const updateLabels = useCallback(
    async (id: string, issuer: string, account: string) => {
      if (live) {
        await backend.updateLabels(id, issuer, account);
        refresh();
      } else {
        setMockEntries((list) => list.map((e) => (e.id === id ? { ...e, issuer, account } : e)));
      }
    },
    [live],
  );

  const reorder = useCallback(
    async (ids: string[]) => {
      const sort = (list: UiEntry[]) => {
        const rank = new Map(ids.map((id, i) => [id, i]));
        const at = (e: UiEntry) => rank.get(e.id) ?? ids.length; // unlisted stay last
        return [...list].sort((a, b) => at(a) - at(b));
      };
      if (live) {
        setLiveEntries(sort); // optimistic, so the dropped row doesn't jump back
        try {
          await backend.reorderEntries(ids);
        } finally {
          refresh();
        }
      } else {
        setMockEntries(sort);
      }
    },
    [live, refresh],
  );

  const setFavorite = useCallback(
    async (id: string, favorite: boolean) => {
      const flip = (list: UiEntry[]) => list.map((e) => (e.id === id ? { ...e, favorite } : e));
      if (live) {
        setLiveEntries(flip); // optimistic, so the star responds immediately
        try {
          await backend.setFavorite(id, favorite);
        } finally {
          refresh();
        }
      } else {
        setMockEntries(flip);
      }
    },
    [live, refresh],
  );

  return {
    live,
    entries: live ? liveEntries : mockEntries,
    codeOf,
    addUri,
    addManual,
    remove,
    updateLabels,
    reorder,
    setFavorite,
    refresh,
  };
}

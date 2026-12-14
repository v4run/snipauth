/* App.tsx — navigation shell tying the screens together.
 *
 * Data flows through useVault(): real encrypted vault + RFC 6238 codes under
 * Tauri, deterministic mock in a plain browser. The .controls strip is
 * preview-only chrome to reach every screen/theme/density in a browser; in the
 * Tauri build navigation happens through the in-app affordances. */

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Theme } from "./lib/data";
import { backend, DEFAULT_SETTINGS, isTauri, type Settings } from "./lib/backend";
import { useVault, type UiEntry } from "./lib/runtime";
import { EmptyView, ListView, type Density } from "./screens/ListView";
import { DetailView } from "./screens/DetailView";
import { CaptureView, type CaptureState } from "./screens/CaptureView";
import { ManualAddView } from "./screens/ManualAddView";
import { SettingsView } from "./screens/SettingsView";
import { TrayView } from "./screens/TrayView";

type Scene = "window" | "capture" | "tray";
type View = "list" | "detail" | "manual" | "settings" | "empty";

export default function App() {
  const vault = useVault();
  const [theme, setTheme] = useState<Theme>("dark");
  const [density, setDensity] = useState<Density>("compact");
  const [scene, setScene] = useState<Scene>("window");
  const [view, setView] = useState<View>("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [capState, setCapState] = useState<CaptureState>("select");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  // Load persisted settings (and apply a fixed theme) under Tauri.
  useEffect(() => {
    if (!isTauri()) return;
    backend
      .getSettings()
      .then((s) => {
        setSettings(s);
        if (s.theme === "dark" || s.theme === "light") setTheme(s.theme);
      })
      .catch((e) => console.error("getSettings failed", e));
  }, []);

  const saveSettings = (s: Settings) => {
    setSettings(s);
    if (isTauri()) backend.setSettings(s).catch((e) => console.error("setSettings failed", e));
  };

  // Tray menu navigation ("open" / "manual" / "settings").
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen<string>("navigate", (e) => {
      setScene("window");
      setView((e.payload as View) ?? "list");
    })
      .then((un) => (cancelled ? un() : (unlisten = un)))
      .catch((err) => console.error("navigate listen failed", err));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const copy = (text: string) => {
    // Live path goes through copy_code so the backend can auto-clear later.
    if (vault.live) backend.copyCode(text).catch((e) => console.error("copy_code failed", e));
    else navigator.clipboard?.writeText(text).catch(() => {});
  };

  const openWindow = (v: View = "list") => {
    setScene("window");
    setView(v);
  };
  const startCapture = () => {
    if (vault.live) {
      // Real OS overlay window (transparent region selection).
      backend.startCapture().catch((e) => console.error("start_capture failed", e));
      return;
    }
    // Browser preview: simulated overlay scene.
    setCapState("select");
    setScene("capture");
  };
  const openDetail = (e: UiEntry) => {
    setSelectedId(e.id);
    setView("detail");
  };

  // Esc cancels capture (mirrors the in-overlay hint).
  useEffect(() => {
    if (scene !== "capture") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") openWindow("list");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scene]);

  const selected = vault.entries.find((e) => e.id === selectedId) ?? vault.entries[0];

  // The set of main-window views, shared by the live app and the preview frame.
  const windowView = (
    <>
      {view === "list" && (
        <ListView
          theme={theme}
          density={density}
          entries={vault.entries}
          codeOf={vault.codeOf}
          onCopy={copy}
          onDetail={openDetail}
          onCapture={startCapture}
          onMore={() => setView("settings")}
          onReorder={(ids) =>
            vault.reorder(ids).catch((e) => console.error("reorder_entries failed", e))
          }
        />
      )}
      {view === "empty" && <EmptyView theme={theme} onCapture={startCapture} />}
      {view === "detail" &&
        (selected ? (
          <DetailView
            theme={theme}
            entry={selected}
            code={vault.codeOf(selected.id)}
            onBack={() => setView("list")}
            onToggleFavorite={(id, fav) =>
              vault.setFavorite(id, fav).catch((e) => console.error("set_favorite failed", e))
            }
            onDelete={(id) => {
              vault.remove(id);
              setView("list");
            }}
            onSaveLabels={(id, issuer, account) => {
              vault.updateLabels(id, issuer, account);
              setView("list");
            }}
            onCopy={copy}
          />
        ) : (
          <EmptyView theme={theme} onCapture={startCapture} />
        ))}
      {view === "manual" && (
        <ManualAddView
          theme={theme}
          onBack={() => setView("list")}
          onAddUri={(uri) => {
            vault.addUri(uri).finally(() => setView("list"));
          }}
          onAddManual={(e) => {
            vault.addManual({ ...e, id: "" }).finally(() => setView("list"));
          }}
        />
      )}
      {view === "settings" && (
        <SettingsView
          theme={theme}
          value={settings}
          onChange={saveSettings}
          onBack={() => setView("list")}
          onTheme={setTheme}
        />
      )}
    </>
  );

  // Real desktop app: the UI fills the native window, no preview chrome.
  // (The capture overlay and tray are separate OS windows / native menus.)
  if (vault.live) {
    return <div className="app-live">{windowView}</div>;
  }

  return (
    <div className="stage">
      <div className="controls" data-theme="dark">
        <div className="grp">
          <span className="lbl">Theme</span>
          <button className={theme === "dark" ? "on" : ""} onClick={() => setTheme("dark")}>
            Dark
          </button>
          <button className={theme === "light" ? "on" : ""} onClick={() => setTheme("light")}>
            Light
          </button>
        </div>

        <div className="grp">
          <span className="lbl">Screen</span>
          <button className={scene === "window" ? "on" : ""} onClick={() => openWindow("list")}>
            Window
          </button>
          <button className={scene === "capture" ? "on" : ""} onClick={startCapture}>
            Capture
          </button>
          <button className={scene === "tray" ? "on" : ""} onClick={() => setScene("tray")}>
            Tray
          </button>
        </div>

        {scene === "window" && (
          <>
            <div className="grp">
              <span className="lbl">View</span>
              <button className={view === "list" ? "on" : ""} onClick={() => setView("list")}>
                List
              </button>
              <button className={view === "detail" ? "on" : ""} onClick={() => setView("detail")}>
                Detail
              </button>
              <button className={view === "manual" ? "on" : ""} onClick={() => setView("manual")}>
                Manual
              </button>
              <button
                className={view === "settings" ? "on" : ""}
                onClick={() => setView("settings")}
              >
                Settings
              </button>
              <button className={view === "empty" ? "on" : ""} onClick={() => setView("empty")}>
                Empty
              </button>
            </div>
            {(view === "list" || view === "empty") && (
              <div className="grp">
                <span className="lbl">Density</span>
                <button
                  className={density === "compact" ? "on" : ""}
                  onClick={() => setDensity("compact")}
                >
                  A · Compact
                </button>
                <button
                  className={density === "roomy" ? "on" : ""}
                  onClick={() => setDensity("roomy")}
                >
                  B · Roomy
                </button>
              </div>
            )}
          </>
        )}

        {scene === "capture" && (
          <div className="grp">
            <span className="lbl">State</span>
            <button
              className={capState === "select" ? "on" : ""}
              onClick={() => setCapState("select")}
            >
              Select
            </button>
            <button
              className={capState === "success" ? "on" : ""}
              onClick={() => setCapState("success")}
            >
              Success
            </button>
            <button
              className={capState === "error" ? "on" : ""}
              onClick={() => setCapState("error")}
            >
              Error
            </button>
          </div>
        )}

        <span className="spacer" />
        <span className="hint">SnipAuth · {vault.live ? "live vault" : "design preview"}</span>
      </div>

      {scene === "window" && <div className="frame window">{windowView}</div>}

      {scene === "capture" && (
        <div
          className="frame scene"
          onClick={() => capState === "select" && setCapState("success")}
        >
          <CaptureView
            state={capState}
            onRetry={() => setCapState("select")}
            onDone={() => openWindow("list")}
          />
        </div>
      )}

      {scene === "tray" && (
        <div className="frame scene">
          <TrayView
            theme={theme}
            entries={vault.entries}
            codeOf={vault.codeOf}
            onCapture={startCapture}
            onOpen={() => openWindow("list")}
            onManual={() => openWindow("manual")}
            onSettings={() => openWindow("settings")}
          />
        </div>
      )}
    </div>
  );
}

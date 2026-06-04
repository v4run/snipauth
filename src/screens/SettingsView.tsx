/* SettingsView.tsx — capture mode, clipboard auto-clear, hotkey, theme, tray.
 * Controlled by the persisted Settings (see backend.ts); every change is saved
 * via onChange. */

import type { Theme } from "../lib/data";
import type { Settings } from "../lib/backend";
import { Icon } from "../lib/Icon";
import { WindowFrame } from "../components/WindowFrame";

function Toggle({ on }: { on: boolean }) {
  return <div className={"sw" + (on ? " on" : "")} />;
}

export function SettingsView({
  theme = "dark",
  value,
  onChange,
  onBack,
  onTheme,
}: {
  theme?: Theme;
  value: Settings;
  onChange: (s: Settings) => void;
  onBack: () => void;
  onTheme?: (t: Theme) => void;
}) {
  const set = (patch: Partial<Settings>) => onChange({ ...value, ...patch });

  const pickTheme = (t: Settings["theme"]) => {
    set({ theme: t });
    if (t === "dark" || t === "light") onTheme?.(t);
  };

  return (
    <WindowFrame theme={theme}>
      <div className="sa-backbar">
        <button className="sa-back" onClick={onBack}>
          <Icon name="chevL" size={18} /> All codes
        </button>
        <div style={{ fontSize: 15, fontWeight: 700, marginLeft: 4 }}>Settings</div>
      </div>
      <div className="sa-settings">
        <div className="sa-group">
          <div className="gl">Capture</div>
          <div
            className="sa-rowitem"
            style={{ flexDirection: "column", alignItems: "stretch", gap: 11 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div className="ri-text">
                <div className="ri-title">Capture mode</div>
                <div className="ri-sub">How the screen looks while you select a region.</div>
              </div>
            </div>
            <div className="sa-seg">
              <button
                className={value.captureMode === "live" ? "on" : ""}
                onClick={() => set({ captureMode: "live" })}
              >
                Live overlay
              </button>
              <button
                className={value.captureMode === "frozen" ? "on" : ""}
                onClick={() => set({ captureMode: "frozen" })}
              >
                Frozen screenshot
              </button>
            </div>
          </div>
          <div className="sa-rowitem">
            <div className="ri-text">
              <div className="ri-title">Global capture hotkey</div>
              <div className="ri-sub">Trigger region capture from anywhere.</div>
            </div>
            <span className="ri-ctl sa-kbd">⌘ ⇧ 9</span>
          </div>
        </div>

        <div className="sa-group">
          <div className="gl">Clipboard</div>
          <div className="sa-rowitem">
            <div className="ri-text">
              <div className="ri-title">Auto-clear after copy</div>
              <div className="ri-sub">Wipe the clipboard once the timer runs out.</div>
            </div>
            <div
              className="ri-ctl"
              onClick={() => set({ clipboardAutoClear: !value.clipboardAutoClear })}
              style={{ cursor: "pointer" }}
            >
              <Toggle on={value.clipboardAutoClear} />
            </div>
          </div>
          <div className="sa-rowitem" style={{ opacity: value.clipboardAutoClear ? 1 : 0.45 }}>
            <div className="ri-text">
              <div className="ri-title">Clear duration</div>
              <div className="ri-sub">Seconds before the copied code is cleared.</div>
            </div>
            <div className="ri-ctl sa-stepper">
              <button
                onClick={() =>
                  set({ clipboardClearSecs: Math.max(5, value.clipboardClearSecs - 5) })
                }
              >
                −
              </button>
              <span className="v">{value.clipboardClearSecs}s</span>
              <button
                onClick={() =>
                  set({ clipboardClearSecs: Math.min(120, value.clipboardClearSecs + 5) })
                }
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="sa-group">
          <div className="gl">Appearance</div>
          <div
            className="sa-rowitem"
            style={{ flexDirection: "column", alignItems: "stretch", gap: 11 }}
          >
            <div className="ri-text">
              <div className="ri-title">Theme</div>
              <div className="ri-sub">Match your system or pick a fixed look.</div>
            </div>
            <div className="sa-seg">
              <button
                className={value.theme === "dark" ? "on" : ""}
                onClick={() => pickTheme("dark")}
              >
                Dark
              </button>
              <button
                className={value.theme === "light" ? "on" : ""}
                onClick={() => pickTheme("light")}
              >
                Light
              </button>
              <button
                className={value.theme === "system" ? "on" : ""}
                onClick={() => pickTheme("system")}
              >
                System
              </button>
            </div>
          </div>
        </div>

        <div className="sa-group">
          <div className="gl">System</div>
          <div className="sa-rowitem">
            <div className="ri-text">
              <div className="ri-title">
                Start in {theme === "light" ? "menu bar" : "system tray"}
              </div>
              <div className="ri-sub">Launch hidden and run in the background.</div>
            </div>
            <div
              className="ri-ctl"
              onClick={() => set({ startInTray: !value.startInTray })}
              style={{ cursor: "pointer" }}
            >
              <Toggle on={value.startInTray} />
            </div>
          </div>
        </div>
      </div>
    </WindowFrame>
  );
}

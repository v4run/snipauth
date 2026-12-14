/* TrayView.tsx — system tray / menu bar dropdown with recent codes + actions. */

import type { Theme } from "../lib/data";
import type { UiCode, UiEntry } from "../lib/runtime";
import { Badge, CodeText, MiniRing } from "../lib/primitives";
import { Icon } from "../lib/Icon";

export function TrayView({
  theme = "dark",
  entries,
  codeOf,
  onCapture,
  onOpen,
  onManual,
  onSettings,
}: {
  theme?: Theme;
  entries: UiEntry[];
  codeOf: (id: string) => UiCode;
  onCapture?: () => void;
  onOpen?: () => void;
  onManual?: () => void;
  onSettings?: () => void;
}) {
  const favourites = entries.filter((e) => e.favorite);
  return (
    <div className="tray-scene">
      <div className="tray-menubar">
        <span className="mi brand" />
        <span className="mi">File</span>
        <span className="mi">Edit</span>
        <span className="mi">View</span>
        <span className="grow" />
        <span className="icn">
          <Icon name="grid" size={14} />
        </span>
        <span className="icn active">
          <Icon name="shield" size={14} />
        </span>
        <span className="mi" style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
          9:41
        </span>
      </div>

      <div className="tray-menu" data-theme={theme}>
        <div className="tray-head">
          <div className="badge">
            <Icon name="shield" size={16} />
          </div>
          <div>
            <div className="t">SnipAuth</div>
            <div className="s">{entries.length} codes · vault unlocked</div>
          </div>
        </div>

        <button
          className="tray-item"
          style={{ color: "var(--accent)", fontWeight: 600 }}
          onClick={onCapture}
        >
          <span className="ic" style={{ color: "var(--accent)" }}>
            <Icon name="scan" size={17} />
          </span>
          Capture QR code
          <span className="sc">⌘⇧9</span>
        </button>

        <div className="tray-sep" />
        <div className="tray-mini-label">Favourites</div>
        {favourites.length === 0 && (
          <div className="tray-mini-label" style={{ textTransform: "none", letterSpacing: 0 }}>
            Star a code to pin it here
          </div>
        )}
        {favourites.map((e) => {
          const t = codeOf(e.id);
          return (
            <div className="tray-recent" key={e.id}>
              <Badge issuer={e.issuer} className="sm" />
              <div className="meta">
                <div className="ti">{e.issuer}</div>
                <div className="code">
                  <CodeText value={t.code} />
                </div>
              </div>
              <MiniRing frac={t.frac} remaining={t.remaining} />
            </div>
          );
        })}

        <div className="tray-sep" />
        <button className="tray-item" onClick={onOpen}>
          <span className="ic">
            <Icon name="grid" size={17} />
          </span>{" "}
          Open SnipAuth
        </button>
        <button className="tray-item" onClick={onManual}>
          <span className="ic">
            <Icon name="plus" size={17} />
          </span>{" "}
          Add code manually
        </button>
        <button className="tray-item" onClick={onSettings}>
          <span className="ic">
            <Icon name="gear" size={17} />
          </span>{" "}
          Settings…
        </button>
        <div className="tray-sep" />
        <button className="tray-item danger">
          <span className="ic">
            <Icon name="power" size={17} />
          </span>{" "}
          Quit SnipAuth
        </button>
      </div>
    </div>
  );
}

/* ListView.tsx — main list view (density A compact, density B roomy) + empty.
 * Data comes from useVault() via props, so it renders mock codes in the browser
 * preview and real backend codes under Tauri without any change here. */

import { useRef, useState } from "react";
import type { Theme } from "../lib/data";
import type { UiCode, UiEntry } from "../lib/runtime";
import { Badge, CodeText, Ring } from "../lib/primitives";
import { Icon } from "../lib/Icon";
import { Toast, TopBar, WindowFrame } from "../components/WindowFrame";

export type Density = "compact" | "roomy";

function CompactRow({
  e,
  t,
  copied,
  onCopy,
  onDetail,
}: {
  e: UiEntry;
  t: UiCode;
  copied: boolean;
  onCopy: (e: UiEntry, display: string) => void;
  onDetail: (e: UiEntry) => void;
}) {
  return (
    <div className={"row" + (copied ? " copied" : "")} onClick={() => onCopy(e, t.display)}>
      <Badge issuer={e.issuer} className="sm" />
      <div className="meta">
        <div className="issuer">{e.issuer}</div>
        <div className="account">{e.account}</div>
      </div>
      {copied ? (
        <span className="copied-tag">
          <Icon name="check" size={15} /> Copied
        </span>
      ) : (
        <div className="code">
          <CodeText value={t.code} />
        </div>
      )}
      <Ring frac={t.frac} remaining={t.remaining} size={30} stroke={3} />
      <span
        className="chev"
        title="Details"
        onClick={(ev) => {
          ev.stopPropagation();
          onDetail(e);
        }}
      >
        <Icon name="chevR" size={18} />
      </span>
    </div>
  );
}

function RoomyCard({
  e,
  t,
  copied,
  onCopy,
  onDetail,
}: {
  e: UiEntry;
  t: UiCode;
  copied: boolean;
  onCopy: (e: UiEntry, display: string) => void;
  onDetail: (e: UiEntry) => void;
}) {
  const warn = t.remaining <= 5;
  return (
    <div
      className={"card" + (warn ? " warn" : "") + (copied ? " copied" : "")}
      onClick={() => onCopy(e, t.display)}
    >
      <div className="head">
        <Badge issuer={e.issuer} />
        <div className="meta">
          <div className="issuer">{e.issuer}</div>
          <div className="account">{e.account}</div>
        </div>
        <span
          className="chev"
          title="Details"
          onClick={(ev) => {
            ev.stopPropagation();
            onDetail(e);
          }}
        >
          <Icon name="chevR" size={18} />
        </span>
      </div>
      <div className="codewrap">
        {copied ? (
          <span className="copied-tag" style={{ fontSize: 15 }}>
            <Icon name="check" size={18} /> Copied to clipboard
          </span>
        ) : (
          <div className="code">
            <CodeText value={t.code} />
          </div>
        )}
        {!copied && <div className="secs">{t.remaining}s</div>}
      </div>
      <div className="bar">
        <i style={{ width: t.frac * 100 + "%" }} />
      </div>
    </div>
  );
}

export function ListView({
  theme = "dark",
  density = "compact",
  entries,
  codeOf,
  onCopy,
  onDetail,
  onCapture,
  onMore,
}: {
  theme?: Theme;
  density?: Density;
  entries: UiEntry[];
  codeOf: (id: string) => UiCode;
  onCopy: (text: string) => void;
  onDetail: (e: UiEntry) => void;
  onCapture: () => void;
  onMore: () => void;
}) {
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const tRef = useRef<ReturnType<typeof setTimeout>>();

  const copy = (e: UiEntry, display: string) => {
    onCopy(display.replace(/\s/g, ""));
    setCopiedId(e.id);
    setToast(display);
    clearTimeout(tRef.current);
    tRef.current = setTimeout(() => {
      setCopiedId(null);
      setToast(null);
    }, 1600);
  };

  const q = query.trim().toLowerCase();
  const visible = q
    ? entries.filter(
        (e) => e.issuer.toLowerCase().includes(q) || e.account.toLowerCase().includes(q),
      )
    : entries;
  const shown = density === "roomy" ? visible.slice(0, 5) : visible;

  return (
    <WindowFrame theme={theme}>
      <TopBar query={query} onQuery={setQuery} onCapture={onCapture} onMore={onMore} />
      <div className={"sa-list " + density}>
        {shown.length === 0 ? (
          <div className="sa-section-label" style={{ textAlign: "center", padding: "40px 8px" }}>
            {q ? `No matches for “${query}”` : "No codes yet"}
          </div>
        ) : density === "compact" ? (
          shown.map((e) => (
            <CompactRow
              key={e.id}
              e={e}
              t={codeOf(e.id)}
              copied={copiedId === e.id}
              onCopy={copy}
              onDetail={onDetail}
            />
          ))
        ) : (
          shown.map((e) => (
            <RoomyCard
              key={e.id}
              e={e}
              t={codeOf(e.id)}
              copied={copiedId === e.id}
              onCopy={copy}
              onDetail={onDetail}
            />
          ))
        )}
      </div>
      <Toast show={!!toast}>
        Copied <span className="mono">{toast}</span>
      </Toast>
    </WindowFrame>
  );
}

export function EmptyView({ theme = "dark", onCapture }: { theme?: Theme; onCapture: () => void }) {
  return (
    <WindowFrame theme={theme}>
      <TopBar query="" onQuery={() => {}} onCapture={onCapture} onMore={() => {}} />
      <div className="sa-empty">
        <div className="glyph">
          <Icon name="qr" size={36} />
        </div>
        <h2>No codes yet</h2>
        <p>
          Capture a QR code from any 2FA setup screen and SnipAuth will generate the codes for you.
        </p>
        <button className="sa-capture" onClick={onCapture}>
          <Icon name="plus" size={17} /> Capture your first code
        </button>
      </div>
    </WindowFrame>
  );
}

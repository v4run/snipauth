/* ListView.tsx — main list view (density A compact, density B roomy) + empty.
 * Data comes from useVault() via props, so it renders mock codes in the browser
 * preview and real backend codes under Tauri without any change here. */

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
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
  handle,
  dragging,
}: {
  e: UiEntry;
  t: UiCode;
  copied: boolean;
  onCopy: (e: UiEntry, display: string) => void;
  onDetail: (e: UiEntry) => void;
  handle?: ReactNode;
  dragging?: boolean;
}) {
  return (
    <div
      data-entry-id={e.id}
      className={"row" + (copied ? " copied" : "") + (dragging ? " dragging" : "")}
      onClick={() => onCopy(e, t.display)}
    >
      {handle}
      <Badge issuer={e.issuer} className="sm" />
      <div className="meta">
        <div className="issuer">
          {e.issuer}
          {e.favorite && (
            <span className="fav-mark" title="Pinned to the menu bar">
              <Icon name="star" size={11} />
            </span>
          )}
        </div>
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
  handle,
  dragging,
}: {
  e: UiEntry;
  t: UiCode;
  copied: boolean;
  onCopy: (e: UiEntry, display: string) => void;
  onDetail: (e: UiEntry) => void;
  handle?: ReactNode;
  dragging?: boolean;
}) {
  const warn = t.remaining <= 5;
  return (
    <div
      data-entry-id={e.id}
      className={
        "card" + (warn ? " warn" : "") + (copied ? " copied" : "") + (dragging ? " dragging" : "")
      }
      onClick={() => onCopy(e, t.display)}
    >
      <div className="head">
        {handle}
        <Badge issuer={e.issuer} />
        <div className="meta">
          <div className="issuer">
            {e.issuer}
            {e.favorite && (
              <span className="fav-mark" title="Pinned to the menu bar">
                <Icon name="star" size={11} />
              </span>
            )}
          </div>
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

/** Drag-to-reorder over the rendered rows (pointer events: WebView HTML5
 * drag-and-drop is unreliable under Tauri). While dragging, `order` is the
 * live preview order; `onCommit` receives it on drop if it changed.
 *
 * Move/up are tracked on `window`, not via pointer capture on the handle:
 * React moves the dragged row's DOM node as the order changes, and moving a
 * node silently drops its pointer capture, so the drop would never arrive. */
function useReorder(
  ids: string[],
  listRef: RefObject<HTMLDivElement>,
  onCommit: (order: string[]) => void,
) {
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  // Live drag state for the window listeners (they outlive any one render).
  const live = useRef<{
    id: string;
    order: string[];
    initial: string;
    others: string[]; // every other row, top to bottom
    mids: number[]; // their midpoints (list-content y), measured at drag start
  } | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const stopRef = useRef<() => void>(() => {});
  useEffect(() => () => stopRef.current(), []); // unmounted mid-drag

  const start = (id: string, ev: React.PointerEvent<HTMLElement>) => {
    const el = listRef.current;
    if (ev.button !== 0 || !el || live.current) return;
    ev.preventDefault();
    ev.stopPropagation();
    const contentY = (clientY: number) => clientY - el.getBoundingClientRect().top + el.scrollTop;
    const others: string[] = [];
    const mids: number[] = [];
    el.querySelectorAll<HTMLElement>("[data-entry-id]").forEach((row) => {
      const rid = row.dataset.entryId!;
      if (rid === id) return;
      const r = row.getBoundingClientRect();
      others.push(rid);
      mids.push(contentY(r.top + r.height / 2));
    });
    live.current = { id, order: ids, initial: ids.join(), others, mids };
    setDrag({ id, order: ids });

    const move = (e: PointerEvent) => {
      const d = live.current;
      if (!d) return;
      const box = el.getBoundingClientRect();
      if (e.clientY < box.top + 28) el.scrollTop -= 8;
      else if (e.clientY > box.bottom - 28) el.scrollTop += 8;
      const y = contentY(e.clientY);
      const order = [...d.others];
      order.splice(d.mids.filter((m) => m < y).length, 0, d.id);
      if (order.join() !== d.order.join()) {
        d.order = order;
        setDrag({ id: d.id, order });
      }
    };
    const finish = (commit: boolean) => {
      const d = live.current;
      stopRef.current();
      if (!d) return;
      // The click that follows pointerup can land on whichever row is under
      // the cursor, which would copy its code; swallow it.
      const swallow = (e: MouseEvent) => e.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      if (commit && d.order.join() !== d.initial) commitRef.current(d.order);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    stopRef.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      stopRef.current = () => {};
      live.current = null;
      setDrag(null);
    };
  };

  /** Keyboard: Up/Down on a focused handle moves the entry one slot. */
  const key = (id: string, ev: React.KeyboardEvent) => {
    const step = ev.key === "ArrowUp" ? -1 : ev.key === "ArrowDown" ? 1 : 0;
    const i = ids.indexOf(id);
    if (!step || i + step < 0 || i + step >= ids.length) return;
    ev.preventDefault();
    const order = [...ids];
    order.splice(i, 1);
    order.splice(i + step, 0, id);
    onCommit(order);
  };

  const handle = (id: string) => (
    <button
      type="button"
      className="grip"
      title="Drag to reorder"
      aria-label="Reorder (drag, or use the up and down arrow keys)"
      onPointerDown={(ev) => start(id, ev)}
      onClick={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => key(id, ev)}
    >
      <Icon name="grip" size={14} />
    </button>
  );

  return { order: drag?.order ?? ids, draggingId: drag?.id ?? null, handle };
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
  onReorder,
}: {
  theme?: Theme;
  density?: Density;
  entries: UiEntry[];
  codeOf: (id: string) => UiCode;
  onCopy: (text: string) => void;
  onDetail: (e: UiEntry) => void;
  onCapture: () => void;
  onMore: () => void;
  /** Receives the full new order of entry ids. Omit to disable reordering. */
  onReorder?: (ids: string[]) => void;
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

  // Reorder only the unfiltered list: dragging within search results has no
  // clear meaning for the entries hidden between them.
  const canReorder = !!onReorder && !q && shown.length > 1;
  const listRef = useRef<HTMLDivElement>(null);
  const byId = new Map(shown.map((e) => [e.id, e]));
  const reorder = useReorder(
    shown.map((e) => e.id),
    listRef,
    (order) => {
      // Roomy shows only the first few; keep the rest after them, in place.
      const rest = entries.map((e) => e.id).filter((id) => !byId.has(id));
      onReorder?.([...order, ...rest]);
    },
  );
  const rows = reorder.order.map((id) => byId.get(id)!).filter(Boolean);
  const rowProps = (e: UiEntry) => ({
    e,
    t: codeOf(e.id),
    copied: copiedId === e.id,
    onCopy: copy,
    onDetail,
    handle: canReorder ? reorder.handle(e.id) : undefined,
    dragging: reorder.draggingId === e.id,
  });

  return (
    <WindowFrame theme={theme}>
      <TopBar query={query} onQuery={setQuery} onCapture={onCapture} onMore={onMore} />
      <div
        ref={listRef}
        className={"sa-list " + density + (reorder.draggingId ? " reordering" : "")}
      >
        {rows.length === 0 ? (
          <div className="sa-section-label" style={{ textAlign: "center", padding: "40px 8px" }}>
            {q ? `No matches for “${query}”` : "No codes yet"}
          </div>
        ) : density === "compact" ? (
          rows.map((e) => <CompactRow key={e.id} {...rowProps(e)} />)
        ) : (
          rows.map((e) => <RoomyCard key={e.id} {...rowProps(e)} />)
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

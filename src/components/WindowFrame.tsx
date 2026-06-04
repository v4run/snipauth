/* WindowFrame.tsx — desktop window chrome, bottom toast, and the app top bar. */

import type { ReactNode } from "react";
import type { Theme } from "../lib/data";
import { Icon } from "../lib/Icon";
import { isTauri } from "../lib/backend";

export function WindowFrame({
  theme = "dark",
  children,
}: {
  theme?: Theme;
  title?: string;
  children: ReactNode;
}) {
  // Under Tauri the OS window already provides a titlebar; only draw the
  // faux macOS titlebar in the browser preview.
  const showTitlebar = !isTauri();
  return (
    <div className="sa-window" data-theme={theme}>
      {showTitlebar && (
        <div className="sa-titlebar">
          <div className="sa-traffic">
            <i className="c-close" />
            <i className="c-min" />
            <i className="c-max" />
          </div>
          <div className="sa-title">
            <b>Snip</b>Auth
          </div>
        </div>
      )}
      {children}
    </div>
  );
}

// Bottom-center toast that auto-hides. Controlled via `show` + `children`.
export function Toast({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div className={"sa-toast" + (show ? " show" : "")}>
      <span className="dot">
        <Icon name="check" size={15} />
      </span>
      {children}
    </div>
  );
}

export function TopBar({
  query,
  onQuery,
  onCapture,
  onMore,
}: {
  query: string;
  onQuery: (v: string) => void;
  onCapture: () => void;
  onMore: () => void;
}) {
  return (
    <div className="sa-topbar">
      <label className="sa-search">
        <Icon name="search" size={16} />
        <input
          placeholder="Search issuers & accounts"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      <button className="sa-iconbtn" title="More" onClick={onMore}>
        <Icon name="more" size={18} />
      </button>
      <button className="sa-capture" title="Capture QR (⌘⇧9)" onClick={onCapture}>
        <Icon name="plus" size={17} /> Capture
      </button>
    </div>
  );
}

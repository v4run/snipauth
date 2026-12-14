/* DetailView.tsx — entry detail (read-only secret/algo, editable labels, delete).
 * Code + entry data are supplied by useVault() via props. */

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { Theme } from "../lib/data";
import type { UiCode, UiEntry } from "../lib/runtime";
import { Badge, CodeText } from "../lib/primitives";
import { Icon } from "../lib/Icon";
import { WindowFrame } from "../components/WindowFrame";

export function DetailView({
  theme = "dark",
  entry,
  code,
  onBack,
  onDelete,
  onSaveLabels,
  onCopy,
  onToggleFavorite,
}: {
  theme?: Theme;
  entry: UiEntry;
  code: UiCode;
  onBack: () => void;
  onDelete: (id: string) => void;
  onSaveLabels: (id: string, issuer: string, account: string) => void;
  onCopy: (text: string) => void;
  onToggleFavorite: (id: string, favorite: boolean) => void;
}) {
  const e = entry;
  const [revealed, setRevealed] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [issuer, setIssuer] = useState(e.issuer);
  const [account, setAccount] = useState(e.account);

  const uri =
    `otpauth://totp/${encodeURIComponent(e.issuer)}:${encodeURIComponent(e.account)}` +
    `?secret=${e.secret}&issuer=${encodeURIComponent(e.issuer)}` +
    `&algorithm=${e.algorithm}&digits=${e.digits}&period=${e.period}`;
  const maskedSecret = e.secret
    .replace(/./g, "•")
    .replace(/(.{4})/g, "$1 ")
    .trim();
  const grouped = e.secret.replace(/(.{4})/g, "$1 ").trim();

  const flash = (k: string, text: string) => {
    onCopy(text);
    setCopied(k);
    setTimeout(() => setCopied(null), 1200);
  };

  return (
    <WindowFrame theme={theme}>
      <div className="sa-backbar">
        <button className="sa-back" onClick={onBack}>
          <Icon name="chevL" size={18} /> All codes
        </button>
        <button
          className={"sa-fav" + (e.favorite ? " on" : "")}
          aria-pressed={e.favorite}
          title={e.favorite ? "Remove from menu-bar favourites" : "Pin to menu-bar favourites"}
          onClick={() => onToggleFavorite(e.id, !e.favorite)}
        >
          <Icon name="star" size={16} /> {e.favorite ? "Favourite" : "Add to favourites"}
        </button>
      </div>

      <div className="sa-detail">
        <div className="sa-hero">
          <Badge issuer={e.issuer} />
          <div style={{ textAlign: "center" }}>
            <div className="h-issuer">{e.issuer}</div>
            <div className="h-account">{e.account}</div>
          </div>
          <div className="h-code">
            <CodeText value={code.code} />
          </div>
          <div className="h-meta">
            <div className="h-bar">
              <i style={{ width: code.frac * 100 + "%" }} />
            </div>
            <span style={{ fontFamily: "var(--font-mono)" }}>{code.remaining}s</span>
          </div>
        </div>

        <div className="sa-fields">
          <div className="sa-field">
            <div className="lbl">Issuer</div>
            <input
              className="sa-input"
              value={issuer}
              onChange={(ev) => setIssuer(ev.target.value)}
            />
          </div>
          <div className="sa-field">
            <div className="lbl">Account name</div>
            <input
              className="sa-input"
              value={account}
              onChange={(ev) => setAccount(ev.target.value)}
            />
          </div>

          <div className="sa-field">
            <div className="lbl">Secret · read-only</div>
            <div className="sa-readout">
              <span className={"val" + (revealed ? " mono" : " faint")}>
                {revealed ? grouped : maskedSecret}
              </span>
              <button
                className="sa-mini"
                title={revealed ? "Hide" : "Reveal"}
                onClick={() => setRevealed((r) => !r)}
              >
                <Icon name={revealed ? "eyeOff" : "eye"} size={17} />
              </button>
              <button
                className="sa-mini"
                title="Copy secret"
                onClick={() => flash("secret", e.secret)}
              >
                <Icon name={copied === "secret" ? "check" : "copy"} size={16} />
              </button>
            </div>
          </div>

          <div className="sa-field">
            <div className="lbl">Parameters · read-only</div>
            <div className="sa-chips">
              <span className="sa-chip">
                algo <b>{e.algorithm}</b>
              </span>
              <span className="sa-chip">
                digits <b>{e.digits}</b>
              </span>
              <span className="sa-chip">
                period <b>{e.period}s</b>
              </span>
              <span className="sa-chip">
                type <b>TOTP</b>
              </span>
            </div>
          </div>

          <div className="sa-field">
            <div className="lbl">otpauth:// URI · read-only</div>
            <div className="sa-readout wrap">
              <span className="val wrap">{uri}</span>
              <button className="sa-mini" title="Copy URI" onClick={() => flash("uri", uri)}>
                <Icon name={copied === "uri" ? "check" : "copy"} size={16} />
              </button>
            </div>
          </div>

          <div className="sa-field">
            <div className="lbl">Transfer · scan to add on another device</div>
            <button
              className="sa-btn"
              style={{ width: "100%" }}
              onClick={() => setShowQr((v) => !v)}
            >
              <Icon name={showQr ? "eyeOff" : "qr"} size={16} />{" "}
              {showQr ? "Hide QR code" : "Show QR code"}
            </button>
            {showQr && (
              <div className="sa-qr">
                <div className="sa-qr-card">
                  <QRCodeSVG
                    value={uri}
                    size={188}
                    level="M"
                    marginSize={2}
                    bgColor="#ffffff"
                    fgColor="#14171d"
                  />
                </div>
                <div className="sa-qr-warn">
                  <Icon name="shield" size={14} /> Anyone who scans this gets full access to this
                  account — only show it to a device you trust.
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="sa-actions">
          <button className="sa-btn primary" onClick={() => onSaveLabels(e.id, issuer, account)}>
            <Icon name="check" size={16} /> Save labels
          </button>
          <button className="sa-btn" onClick={() => flash("code", code.code)}>
            <Icon name={copied === "code" ? "check" : "copy"} size={16} /> Copy code
          </button>
          <button className="sa-btn danger" onClick={() => setConfirming(true)}>
            <Icon name="trash" size={16} /> Delete
          </button>
        </div>
      </div>

      <div
        className={"sa-confirm" + (confirming ? " show" : "")}
        onClick={() => setConfirming(false)}
      >
        <div className="sa-sheet" onClick={(ev) => ev.stopPropagation()}>
          <div className="ttl">Delete {e.issuer}?</div>
          <div className="sub">
            This removes the secret from SnipAuth permanently. You can’t generate codes for this
            account again without re-adding it.
          </div>
          <div className="row-btns">
            <button className="sa-btn ghost" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              className="sa-btn danger"
              style={{ background: "var(--danger-soft)" }}
              onClick={() => {
                setConfirming(false);
                onDelete(e.id);
              }}
            >
              <Icon name="trash" size={16} /> Delete entry
            </button>
          </div>
        </div>
      </div>
    </WindowFrame>
  );
}

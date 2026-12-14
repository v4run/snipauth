/* ManualAddView.tsx — manual add form (paste otpauth link OR enter details). */

import { useState } from "react";
import type { Algorithm, Theme } from "../lib/data";
import type { UiEntry } from "../lib/runtime";
import { Icon } from "../lib/Icon";
import { WindowFrame } from "../components/WindowFrame";

type Mode = "uri" | "manual";

export function ManualAddView({
  theme = "dark",
  onBack,
  onAddUri,
  onAddManual,
}: {
  theme?: Theme;
  onBack: () => void;
  onAddUri: (uri: string) => void;
  onAddManual: (e: Omit<UiEntry, "id" | "favorite">) => void;
}) {
  const [mode, setMode] = useState<Mode>("uri");
  const [adv, setAdv] = useState(false);
  const [uri, setUri] = useState(
    "otpauth://totp/GitHub:varun@gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub",
  );
  const [issuer, setIssuer] = useState("");
  const [account, setAccount] = useState("");
  const [secret, setSecret] = useState("");
  const [algorithm, setAlgorithm] = useState<Algorithm>("SHA1");
  const [digits, setDigits] = useState(6);
  const [period, setPeriod] = useState(30);

  const submit = () => {
    if (mode === "uri") {
      onAddUri(uri.trim());
    } else {
      onAddManual({
        issuer,
        account,
        secret: secret.replace(/\s/g, ""),
        algorithm,
        digits,
        period,
      });
    }
  };

  return (
    <WindowFrame theme={theme}>
      <div className="sa-backbar">
        <button className="sa-back" onClick={onBack}>
          <Icon name="chevL" size={18} /> All codes
        </button>
      </div>
      <div className="sa-form">
        <div className="sa-form-title">Add manually</div>
        <div className="sa-form-sub">
          When you can’t capture a QR code, paste the setup link or enter the details by hand.
        </div>

        <div className="sa-seg" style={{ marginBottom: 16 }}>
          <button className={mode === "uri" ? "on" : ""} onClick={() => setMode("uri")}>
            Paste otpauth:// link
          </button>
          <button className={mode === "manual" ? "on" : ""} onClick={() => setMode("manual")}>
            Enter details
          </button>
        </div>

        {mode === "uri" ? (
          <div className="sa-field-g">
            <label className="lbl">Setup link</label>
            <input
              className="sa-input mono"
              placeholder="otpauth://totp/GitHub:varun@…?secret=…"
              value={uri}
              onChange={(e) => setUri(e.target.value)}
            />
            <div
              style={{
                fontSize: 12,
                color: "var(--text-muted)",
                marginTop: 8,
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Icon name="check" size={14} /> The link’s issuer, account &amp; secret are parsed on
              add.
            </div>
          </div>
        ) : (
          <>
            <div className="sa-field-g">
              <label className="lbl">Issuer</label>
              <input
                className="sa-input"
                placeholder="e.g. GitHub"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
              />
            </div>
            <div className="sa-field-g">
              <label className="lbl">Account name</label>
              <input
                className="sa-input"
                placeholder="e.g. varun@gmail.com"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
              />
            </div>
            <div className="sa-field-g">
              <label className="lbl">Secret key</label>
              <input
                className="sa-input mono"
                placeholder="Base32 secret"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </div>

            <button className="sa-disclosure" aria-expanded={adv} onClick={() => setAdv((a) => !a)}>
              Advanced options
              <span className="chev">
                <Icon name="chevR" size={18} />
              </span>
            </button>
            {adv && (
              <div className="sa-adv">
                <div>
                  <label
                    className="lbl"
                    style={{
                      display: "block",
                      marginBottom: 7,
                      fontSize: 12,
                      fontWeight: 600,
                      color: "var(--text-muted)",
                    }}
                  >
                    Algorithm
                  </label>
                  <div className="sa-seg small">
                    {(["SHA1", "SHA256", "SHA512"] as Algorithm[]).map((a) => (
                      <button
                        key={a}
                        className={algorithm === a ? "on" : ""}
                        onClick={() => setAlgorithm(a)}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  className="full"
                  style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
                >
                  <div>
                    <label
                      className="lbl"
                      style={{
                        display: "block",
                        marginBottom: 7,
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-muted)",
                      }}
                    >
                      Digits
                    </label>
                    <div className="sa-seg small">
                      {[6, 7, 8].map((d) => (
                        <button
                          key={d}
                          className={digits === d ? "on" : ""}
                          onClick={() => setDigits(d)}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label
                      className="lbl"
                      style={{
                        display: "block",
                        marginBottom: 7,
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-muted)",
                      }}
                    >
                      Period
                    </label>
                    <input
                      className="sa-input mono"
                      value={period}
                      onChange={(e) => setPeriod(Number(e.target.value) || 30)}
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        <div className="sa-actions" style={{ padding: "16px 0 0" }}>
          <button
            className="sa-btn ghost"
            style={{ flex: "0 0 auto", minWidth: 88 }}
            onClick={onBack}
          >
            Cancel
          </button>
          <button className="sa-btn primary" onClick={submit}>
            <Icon name="plus" size={16} /> Add code
          </button>
        </div>
      </div>
    </WindowFrame>
  );
}

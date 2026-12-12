# SnipAuth

A cross-platform desktop **TOTP authenticator** (Windows · Linux · macOS) whose
standout feature is **screen-region QR capture**: draw a rectangle over any part
of the screen and SnipAuth decodes the `otpauth://` QR inside it to add a new
2FA entry.

Built with **Tauri v2** (Rust backend + React/TypeScript frontend). Secrets are
encrypted at rest with ChaCha20-Poly1305 under a master key held in the OS
keychain; codes are generated per **RFC 6238**.

## Install

macOS, via [Homebrew](https://brew.sh):

```bash
brew install --cask v4run/tap/snipauth
```

Or download the `.dmg` from
[Releases](https://github.com/v4run/snipauth/releases).

### Screen Recording permission (macOS)

QR capture needs **Screen Recording** access. Without it, macOS hands the app
a screenshot of just the wallpaper, so captures fail with "no QR found".

SnipAuth is ad-hoc signed, and macOS ties the grant to that exact build. After
**every install, upgrade or local rebuild** the old grant stops applying, even
though System Settings still shows SnipAuth switched on. To grant it again:

1. Quit SnipAuth.
2. Clear the stale grant:

   ```bash
   tccutil reset ScreenCapture dev.snipauth.app
   ```

   Or, in System Settings → Privacy & Security → Screen Recording, select
   SnipAuth and remove it with **–**. Toggling it off and on is not enough.

3. Open SnipAuth and start a capture. When macOS asks, allow Screen Recording
   (or add SnipAuth in that same settings pane).
4. Quit and reopen SnipAuth. macOS only applies the grant after a relaunch.

## Stack

| Layer         | Tech                                           |
| ------------- | ---------------------------------------------- |
| Frontend      | React 18 + TypeScript + Vite                   |
| Desktop shell | Tauri v2                                       |
| Crypto        | ChaCha20-Poly1305 vault · `keyring` master key |
| TOTP          | RFC 6238 (`hmac` + `sha1`/`sha2` + `base32`)   |
| Capture       | `xcap` (screen capture) + `rqrr` (QR decode)   |

## Layout

```
index.html              fonts (Manrope + JetBrains Mono)
src/                    frontend
  design.css            design system (from the Claude Design handoff)
  shell.css             base reset + browser preview staging
  overlay.css           transparent capture-overlay window styling
  lib/
    data.ts             types + deterministic mock clock (browser preview)
    backend.ts          typed client over the Tauri IPC commands
    runtime.ts          useVault() — backend under Tauri, mock in a browser
    Icon.tsx, primitives.tsx
  components/WindowFrame.tsx
  screens/              List · Detail · ManualAdd · Settings · Tray
                        CaptureOverlay (real) · CaptureView (preview)
  App.tsx               navigation shell
src-tauri/              Rust backend
  src/
    totp.rs             RFC 6238 (unit-tested against the spec vectors)
    otpauth.rs          otpauth:// parse/build
    vault.rs            encrypted vault + keychain master key
    capture.rs          screen capture + QR decode
    commands.rs         IPC commands + DTOs
    lib.rs / main.rs    app assembly
  tauri.conf.json, capabilities/default.json
  icons/              icon set + app-icon.svg / tray-template.svg sources
scripts/render-icons.mjs  SVG -> raster icon assets (resvg)
```

The frontend runs two ways. In a **plain browser** (`npm run dev`) there is no
Tauri runtime, so `useVault()` serves deterministic mock codes — useful for
reviewing the design. Under **Tauri** (`npm run tauri dev`) the same screens talk
to the Rust vault for real encrypted secrets and RFC 6238 codes.

## Develop

```bash
npm install

# design preview in the browser (mock data)
npm run dev            # http://localhost:1420

# real desktop app (Rust backend + native window)
npm run tauri dev

# production bundles (release compile + packaging)
npm run tauri build
```

### Formatting

```bash
npm run format                            # Prettier — frontend (ts/tsx/css/json)
npm run format:check                      # verify without writing
cargo fmt --manifest-path src-tauri/Cargo.toml   # rustfmt — backend
```

### Icons

The icons come from SVG sources in `src-tauri/icons/` (a Claude Design handoff:
a QR finder-pattern framed by snip-marquee corner brackets):

- `app-icon.svg` — full-color app icon master
- `tray-template.svg` — monochrome menu-bar template (black + alpha; macOS
  recolors it for light/dark via `icon_as_template`)

Regenerate the raster assets after editing a source:

```bash
node scripts/render-icons.mjs               # SVG -> _app-icon-1024.png + tray-template.png
npm run tauri icon src-tauri/icons/_app-icon-1024.png   # regenerates the .icns/.ico/PNG set
```

### Distributables

`npm run tauri build` writes installers to
`src-tauri/target/release/bundle/`:

| Platform | Output                                                    |
| -------- | --------------------------------------------------------- |
| macOS    | `macos/SnipAuth.app`, `dmg/SnipAuth_<version>_<arch>.dmg` |
| Windows  | `msi/*.msi`, `nsis/*-setup.exe`                           |
| Linux    | `deb/*.deb`, `rpm/*.rpm`, `appimage/*.AppImage`           |

Builds are **ad-hoc signed** on macOS (not notarized). For distribution, configure code signing /
notarization (macOS: a Developer ID + `tauri.conf.json > bundle.macOS`;
Windows: a code-signing cert). The standalone `SnipAuth.app` runs locally as-is
(Gatekeeper may require right-click → Open the first time).

### Releasing

Bump `version` in `src-tauri/tauri.conf.json` (and `package.json` /
`src-tauri/Cargo.toml`), commit, then push a matching tag:

```bash
git tag v0.1.0 && git push origin v0.1.0
```

`.github/workflows/release.yml` builds a universal (Intel + Apple Silicon)
`.dmg`, publishes the GitHub Release, and renders
`packaging/homebrew/snipauth.rb.tmpl` into
[v4run/homebrew-tap](https://github.com/v4run/homebrew-tap) with the new version
and sha256. It needs a `HOMEBREW_TAP_TOKEN` repo secret with push access to the
tap.

### Backend tests

```bash
cd src-tauri && cargo test       # RFC 6238 vectors, otpauth round-trips, vault crypto
```

## Screen-region capture

Triggering capture (the Capture button, the tray, or the **⌘⇧9 / Ctrl+Shift+9**
global hotkey) opens a borderless, transparent, always-on-top overlay
(`start_capture`). You drag a rectangle; on release the overlay maps CSS
coordinates to physical screen pixels (its own window origin × scale factor) and
calls `submit_capture`, which briefly hides the overlay, captures that region,
decodes the QR, adds the entry, and emits `vault-changed`. Esc / right-click
cancels (`cancel_capture`).

**Window restore rules:** capture remembers whether the main window was open.
A **successful scan always surfaces the window** (so the new entry is visible);
**cancel** returns to the prior state — so a hotkey-triggered capture from the
hidden menu-bar app stays hidden when cancelled.

> **macOS:** the first capture triggers the system **Screen Recording**
> permission prompt; grant it (and relaunch if asked) or decoding returns
> "No QR code found". macOS 15+/26 also shows a periodic _"bypass the system
> private window picker"_ reminder for any full-screen (non-picker) capture —
> that's expected for region capture and safe to allow; SnipAuth reads video
> frames only (no audio/mic, despite the dialog's generic wording).

## Tray, clipboard, settings

- **System tray** — icon + menu (Capture QR · **live recent codes** · Open ·
  Add manually · Settings · Quit); left-click shows the main window. The three
  recent slots update every second and are clickable to copy. Menu actions emit
  a `navigate` event the frontend listens for. Honors **Start in tray**.
- **Clipboard auto-clear** — copying goes through `copy_code`, which (if enabled)
  clears the clipboard after the configured number of seconds, but only if it
  still holds that exact code.
- **Settings** persist to `settings.json` and drive capture mode, auto-clear
  duration, theme, and start-in-tray.

## Menu-bar app & window behavior

SnipAuth runs as a **menu-bar-only app** on macOS (`ActivationPolicy::Accessory`)
— no dock icon. **Closing the window hides it** instead of quitting
(`on_window_event` → `prevent_close` + `hide`), so the tray icon and the global
hotkey keep working in the background. Quit via the tray's **Quit** or **⌘Q**.

## Capture modes & multi-monitor

- **Multi-monitor** — `open_overlay` opens one transparent overlay _per monitor_,
  so each maps its own CSS→physical coordinates (mixed-DPI safe).
- **Live** (default) — selection interior is transparent; at submit the overlays
  hide, the compositor repaints, and a fresh frame is captured + decoded.
- **Frozen** (no-compositor fallback) — each monitor is captured when the overlay
  opens, painted as the overlay background, and the selection is decoded from
  that still frame.

## IPC commands

`list_entries` · `add_otpauth` · `add_manual` · `delete_entry` ·
`update_labels` · `generate_code` · `generate_all` · `decode_uri` ·
`get_settings` · `set_settings` · `copy_code` ·
`start_capture` · `cancel_capture` · `frozen_shot` · `submit_capture`

A startup error overlay surfaces frontend render errors in the window instead of
a blank screen.

## Status

Feature-complete for v1:

- Full UI — all six screen groups, dark/light
- Rust secure core — RFC 6238 TOTP, ChaCha20-Poly1305 vault, OS-keychain master
  key, `otpauth://` parsing (unit-tested)
- Transparent **multi-monitor capture overlay** (live + frozen modes)
- **Global hotkey** (⌘⇧9)
- **System tray + menu** with live, clickable recent codes
- **Menu-bar-only app** (no dock icon) with close-to-hide
- **Snip-marquee + QR icon** — app icon + adaptive menu-bar template
- **Clipboard auto-clear**
- **Settings persistence**
- **Packaged** distributables via `tauri build` (`.app` + `.dmg` on macOS)

Tooling: rustfmt + Prettier (`npm run format`).

Future: code signing / notarization for distribution, and CI to build the
Windows/Linux bundles.

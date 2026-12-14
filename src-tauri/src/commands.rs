//! Tauri IPC commands — the boundary the React frontend calls into.
//!
//! DTOs use camelCase so they line up with the TypeScript types in the frontend.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::capture::{self, MonitorShot, Region};
use crate::error::{AppError, Result};
use crate::otpauth;
use crate::totp::{self, Algorithm};
use crate::vault::{Entry, Vault};

pub struct AppState {
    pub vault: Mutex<Vault>,
    pub settings_path: std::path::PathBuf,
    /// Per-monitor frames captured when a frozen-mode overlay opens.
    pub frozen: Mutex<Vec<MonitorShot>>,
    /// Whether the main window was visible when capture started, so we only
    /// restore it on cancel/finish if it was open to begin with.
    pub main_was_visible: AtomicBool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EntryDto {
    pub id: String,
    pub issuer: String,
    pub account: String,
    pub secret: String,
    pub algorithm: String,
    pub digits: u32,
    pub period: u64,
    pub favorite: bool,
}

impl From<&Entry> for EntryDto {
    fn from(e: &Entry) -> Self {
        EntryDto {
            id: e.id.clone(),
            issuer: e.issuer.clone(),
            account: e.account.clone(),
            secret: e.secret.clone(),
            algorithm: e.algorithm.as_str().to_string(),
            digits: e.digits,
            period: e.period,
            favorite: e.favorite,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedDto {
    pub issuer: String,
    pub account: String,
    pub secret: String,
    pub algorithm: String,
    pub digits: u32,
    pub period: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeDto {
    pub id: String,
    pub code: String,
    pub display: String,
    pub remaining: u64,
    pub frac: f64,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn code_for(e: &Entry, now: u64) -> Result<CodeDto> {
    let secret = totp::decode_secret(&e.secret)?;
    let code = totp::generate(&secret, now, e.period, e.algorithm, e.digits);
    let display = if code.len() == 6 {
        format!("{} {}", &code[..3], &code[3..])
    } else {
        code.clone()
    };
    let period = e.period.max(1);
    let remaining = period - (now % period);
    Ok(CodeDto {
        id: e.id.clone(),
        code,
        display,
        remaining,
        frac: remaining as f64 / period as f64,
    })
}

#[tauri::command]
pub fn list_entries(state: State<AppState>) -> Result<Vec<EntryDto>> {
    let vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    Ok(vault.entries().iter().map(EntryDto::from).collect())
}

#[tauri::command]
pub fn add_otpauth(state: State<AppState>, uri: String) -> Result<EntryDto> {
    let parsed = otpauth::parse(&uri)?;
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    let entry = vault.add(Entry::from_parsed(parsed))?;
    Ok(EntryDto::from(&entry))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn add_manual(
    state: State<AppState>,
    issuer: String,
    account: String,
    secret: String,
    algorithm: String,
    digits: u32,
    period: u64,
) -> Result<EntryDto> {
    let algorithm = Algorithm::parse(&algorithm)
        .ok_or_else(|| AppError::Other(format!("unknown algorithm '{algorithm}'")))?;
    // Validate the secret decodes before storing it.
    totp::decode_secret(&secret)?;
    let parsed = otpauth::ParsedOtp {
        issuer,
        account,
        secret,
        algorithm,
        digits,
        period,
    };
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    let entry = vault.add(Entry::from_parsed(parsed))?;
    Ok(EntryDto::from(&entry))
}

#[tauri::command]
pub fn delete_entry(state: State<AppState>, id: String) -> Result<()> {
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    vault.delete(&id)
}

#[tauri::command]
pub fn update_labels(
    state: State<AppState>,
    id: String,
    issuer: String,
    account: String,
) -> Result<EntryDto> {
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    let entry = vault.update_labels(&id, issuer, account)?;
    Ok(EntryDto::from(&entry))
}

/// Mark or unmark an entry as a favourite (pinned to the menu bar).
#[tauri::command]
pub fn set_favorite(state: State<AppState>, id: String, favorite: bool) -> Result<EntryDto> {
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    let entry = vault.set_favorite(&id, favorite)?;
    Ok(EntryDto::from(&entry))
}

/// Persist a new list order (entry ids, top to bottom). The tray's recent
/// slots follow this order too.
#[tauri::command]
pub fn reorder_entries(state: State<AppState>, ids: Vec<String>) -> Result<()> {
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    vault.reorder(&ids)
}

#[tauri::command]
pub fn generate_code(state: State<AppState>, id: String) -> Result<CodeDto> {
    let vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    let entry = vault
        .get(&id)
        .ok_or_else(|| AppError::NotFound(id.clone()))?;
    code_for(entry, now_secs())
}

#[tauri::command]
pub fn generate_all(state: State<AppState>) -> Result<Vec<CodeDto>> {
    let now = now_secs();
    let vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    // A single unusable entry must not blank the whole list — fall back to a
    // placeholder code for any that fail to generate.
    Ok(vault
        .entries()
        .iter()
        .map(|e| {
            code_for(e, now).unwrap_or_else(|_| CodeDto {
                id: e.id.clone(),
                code: "------".into(),
                display: "------".into(),
                remaining: 0,
                frac: 0.0,
            })
        })
        .collect())
}

#[tauri::command]
pub fn decode_uri(uri: String) -> Result<ParsedDto> {
    let p = otpauth::parse(&uri)?;
    Ok(ParsedDto {
        issuer: p.issuer,
        account: p.account,
        secret: p.secret,
        algorithm: p.algorithm.as_str().to_string(),
        digits: p.digits,
        period: p.period,
    })
}

/// Capture a screen region, decode the QR, and add the resulting entry.
#[tauri::command]
pub fn capture_qr(
    state: State<AppState>,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<EntryDto> {
    let shots = capture::capture_all()?;
    let uri = capture::decode_region(
        &shots,
        Region {
            x,
            y,
            width,
            height,
        },
    )?;
    let parsed = otpauth::parse(&uri)?;
    let mut vault = state
        .vault
        .lock()
        .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
    let entry = vault.add(Entry::from_parsed(parsed))?;
    Ok(EntryDto::from(&entry))
}

// ---- Settings (non-secret; stored as plain JSON next to the vault) ----

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub capture_mode: String, // "live" | "frozen"
    pub clipboard_auto_clear: bool,
    pub clipboard_clear_secs: u64,
    pub hotkey: String,
    pub theme: String, // "dark" | "light" | "system"
    pub start_in_tray: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            capture_mode: "live".into(),
            clipboard_auto_clear: true,
            clipboard_clear_secs: 30,
            hotkey: "CmdOrControl+Shift+9".into(),
            theme: "system".into(),
            start_in_tray: false,
        }
    }
}

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Result<Settings> {
    match std::fs::read(&state.settings_path) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_default()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Settings::default()),
        Err(e) => Err(e.into()),
    }
}

/// Diagnostic: the frontend reports startup JS errors here so they land in
/// stderr (otherwise a render error is invisible from outside the webview).
#[tauri::command]
pub fn report_js_error(message: String) {
    eprintln!("[snipauth-js] {message}");
}

#[tauri::command]
pub fn set_settings(state: State<AppState>, settings: Settings) -> Result<()> {
    if let Some(parent) = state.settings_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&state.settings_path, serde_json::to_vec_pretty(&settings)?)?;
    Ok(())
}

// ---- Settings + clipboard -------------------------------------------------

/// Read settings from disk, falling back to defaults.
pub fn read_settings(path: &std::path::Path) -> Settings {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn settings_path(app: &AppHandle) -> std::path::PathBuf {
    app.try_state::<AppState>()
        .map(|s| s.settings_path.clone())
        .unwrap_or_default()
}

/// Write text to the clipboard and, if enabled, clear it after N seconds — but
/// only if the clipboard still holds that exact text.
fn clipboard_copy(app: &AppHandle, settings: &Settings, text: String) -> Result<()> {
    app.clipboard()
        .write_text(text.clone())
        .map_err(|e| AppError::Other(e.to_string()))?;

    if settings.clipboard_auto_clear {
        let secs = settings.clipboard_clear_secs.max(1);
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(secs));
            if let Ok(current) = handle.clipboard().read_text() {
                if current == text {
                    let _ = handle.clipboard().clear();
                }
            }
        });
    }
    Ok(())
}

/// Copy a code to the clipboard (with optional auto-clear).
#[tauri::command]
pub fn copy_code(app: AppHandle, state: State<AppState>, text: String) -> Result<()> {
    let settings = read_settings(&state.settings_path);
    clipboard_copy(&app, &settings, text)
}

/// (entry id, "Issuer\tcode") for each favourite, in list order.
fn favourite_items(entries: &[Entry], now: u64) -> Vec<(String, String)> {
    entries
        .iter()
        .filter(|e| e.favorite)
        .map(|e| {
            let label = match code_for(e, now) {
                Ok(c) => format!("{}\t{}", e.issuer, c.display),
                Err(_) => format!("{}\t——————", e.issuer),
            };
            (e.id.clone(), label)
        })
        .collect()
}

/// The tray's favourite rows, computed fresh each tick so the codes stay live.
pub fn tray_favourites(app: &AppHandle) -> Vec<(String, String)> {
    app.try_state::<AppState>()
        .and_then(|s| {
            s.vault
                .lock()
                .ok()
                .map(|v| favourite_items(v.entries(), now_secs()))
        })
        .unwrap_or_default()
}

/// Copy the current code for entry `id` (a tray favourite click).
pub fn copy_entry_code(app: &AppHandle, id: &str) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let code = state
        .vault
        .lock()
        .ok()
        .and_then(|v| v.get(id).and_then(|e| code_for(e, now_secs()).ok()))
        .map(|c| c.code);
    if let Some(code) = code {
        let settings = read_settings(&state.settings_path);
        let _ = clipboard_copy(app, &settings, code);
    }
}

// ---- Capture overlay windows ---------------------------------------------

pub const MAIN_LABEL: &str = "main";
const OVERLAY_PREFIX: &str = "capture-";

fn overlay_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows()
        .into_iter()
        .filter(|(label, _)| label.starts_with(OVERLAY_PREFIX))
        .map(|(_, w)| w)
        .collect()
}

fn set_overlays_visible(app: &AppHandle, visible: bool) {
    for w in overlay_windows(app) {
        let _ = if visible { w.show() } else { w.hide() };
    }
}

fn close_overlays(app: &AppHandle) {
    for w in overlay_windows(app) {
        let _ = w.close();
    }
}

fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window(MAIN_LABEL) {
        let _ = main.show();
        let _ = main.set_focus();
    }
}

/// Restore the main window only if it was open when capture started — a
/// hotkey-triggered capture from a hidden window should return to hidden.
fn restore_main(app: &AppHandle) {
    let restore = app
        .try_state::<AppState>()
        .map(|s| s.main_was_visible.load(Ordering::Relaxed))
        .unwrap_or(true);
    if restore {
        show_main(app);
    }
}

/// Open a transparent capture overlay over every monitor (one window each, so
/// mixed-DPI multi-monitor maps correctly). In frozen mode each monitor is
/// captured up-front and stored so the overlay can paint a still frame and we
/// decode from it instead of re-capturing.
pub fn open_overlay(app: &AppHandle) -> Result<()> {
    if !overlay_windows(app).is_empty() {
        return Ok(()); // already capturing
    }

    let frozen_mode = read_settings(&settings_path(app)).capture_mode == "frozen";
    if frozen_mode {
        let shots = capture::capture_all()?;
        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(mut slot) = state.frozen.lock() {
                *slot = shots;
            }
        }
    }

    // Remember whether the window was open, then hide it so it isn't captured.
    if let Some(main) = app.get_webview_window(MAIN_LABEL) {
        let was_visible = main.is_visible().unwrap_or(false);
        if let Some(state) = app.try_state::<AppState>() {
            state.main_was_visible.store(was_visible, Ordering::Relaxed);
        }
        if was_visible {
            let _ = main.hide();
        }
    }

    let monitors = app
        .available_monitors()
        .map_err(|e| AppError::Capture(e.to_string()))?;
    for (i, monitor) in monitors.iter().enumerate() {
        let pos = *monitor.position();
        let size = *monitor.size();
        let label = format!("{OVERLAY_PREFIX}{i}");
        let overlay = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
            .title("SnipAuth Capture")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .visible(false)
            .build()
            .map_err(|e| AppError::Capture(e.to_string()))?;
        let _ = overlay.set_position(PhysicalPosition::new(pos.x, pos.y));
        let _ = overlay.set_size(PhysicalSize::new(size.width, size.height));
        let _ = overlay.show();
        let _ = overlay.set_focus();
    }
    Ok(())
}

#[tauri::command]
pub fn start_capture(app: AppHandle) -> Result<()> {
    open_overlay(&app)
}

#[tauri::command]
pub fn cancel_capture(app: AppHandle, state: State<AppState>) -> Result<()> {
    close_overlays(&app);
    restore_main(&app); // cancel returns to the prior state (stays hidden if it was)
    if let Ok(mut slot) = state.frozen.lock() {
        slot.clear();
    }
    Ok(())
}

/// Base64 JPEG of the frozen frame for the calling overlay's monitor (empty
/// string in live mode). The overlay paints it as a full-bleed background.
#[tauri::command]
pub fn frozen_shot(window: WebviewWindow, state: State<AppState>) -> Result<String> {
    let shots = state
        .frozen
        .lock()
        .map_err(|_| AppError::Other("frozen lock poisoned".into()))?;
    if shots.is_empty() {
        return Ok(String::new());
    }
    let pos = window
        .outer_position()
        .map_err(|e| AppError::Other(e.to_string()))?;
    let Some(shot) = capture::shot_at(&shots, pos.x, pos.y).or_else(|| shots.first()) else {
        return Ok(String::new());
    };

    let mut buf = Vec::new();
    image::DynamicImage::ImageRgba8(shot.image.clone())
        .into_rgb8()
        .write_to(
            &mut std::io::Cursor::new(&mut buf),
            image::ImageFormat::Jpeg,
        )
        .map_err(|e| AppError::Other(e.to_string()))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/jpeg;base64,{b64}"))
}

/// Decode the QR in the selected region (physical coords). Live mode hides the
/// overlays and grabs a fresh screenshot; frozen mode crops the stored frame.
/// On success the entry is added, overlays close, main returns, and
/// `vault-changed` is emitted. On failure the error returns to the overlay.
#[tauri::command]
pub fn submit_capture(
    app: AppHandle,
    state: State<AppState>,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<EntryDto> {
    let region = Region {
        x,
        y,
        width,
        height,
    };
    let frozen_mode = state.frozen.lock().map(|s| !s.is_empty()).unwrap_or(false);

    if !frozen_mode {
        // Hide our overlays so they aren't in the screenshot; let the compositor
        // repaint before grabbing a fresh frame.
        set_overlays_visible(&app, false);
        std::thread::sleep(Duration::from_millis(120));
    }

    // Decode → parse → validate the secret, so we never store an entry that
    // can't generate codes. Any failure here must restore the overlays.
    let decoded = (|| -> Result<Entry> {
        let uri = if frozen_mode {
            let shots = state
                .frozen
                .lock()
                .map_err(|_| AppError::Other("frozen lock poisoned".into()))?;
            capture::decode_region(&shots, region)?
        } else {
            let shots = capture::capture_all()?;
            capture::decode_region(&shots, region)?
        };
        let parsed = otpauth::parse(&uri)?;
        totp::decode_secret(&parsed.secret)?; // reject invalid Base32 secrets
        Ok(Entry::from_parsed(parsed))
    })();

    let entry = match decoded {
        Ok(entry) => entry,
        Err(e) => {
            if !frozen_mode {
                set_overlays_visible(&app, true); // restore so the overlay can show the error
            }
            return Err(e);
        }
    };

    let dto = {
        let mut vault = state
            .vault
            .lock()
            .map_err(|_| AppError::Other("vault lock poisoned".into()))?;
        EntryDto::from(&vault.add(entry)?)
    };
    if let Ok(mut slot) = state.frozen.lock() {
        slot.clear();
    }
    // A successful scan always surfaces the window so the new entry is visible.
    close_overlays(&app);
    show_main(&app);
    if let Some(main) = app.get_webview_window(MAIN_LABEL) {
        let _ = main.emit("vault-changed", ());
    }
    Ok(dto)
}

// ---- Tray ----------------------------------------------------------------

/// Show + focus the main window and tell the frontend which view to open.
pub fn show_and_navigate(app: &AppHandle, view: &str) {
    if let Some(main) = app.get_webview_window(MAIN_LABEL) {
        let _ = main.show();
        let _ = main.set_focus();
        let _ = main.emit("navigate", view.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: &str, favorite: bool) -> Entry {
        Entry {
            id: id.into(),
            issuer: id.to_uppercase(),
            account: String::new(),
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: Algorithm::Sha1,
            digits: 6,
            period: 30,
            favorite,
        }
    }

    #[test]
    fn tray_favourites_lists_only_favourites_in_list_order() {
        let list = [entry("a", false), entry("c", true), entry("b", true)];
        let favs = favourite_items(&list, 59);
        let ids: Vec<_> = favs.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(ids, ["c", "b"]);
        let code = code_for(&list[1], 59).unwrap();
        assert_eq!(favs[0].1, format!("C\t{}", code.display));
    }
}

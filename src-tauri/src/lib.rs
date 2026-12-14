//! SnipAuth backend — Tauri app assembly.

mod capture;
mod commands;
mod error;
mod otpauth;
mod totp;
mod vault;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

use commands::AppState;
use vault::Vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_clipboard_manager::init());

    #[cfg(desktop)]
    {
        use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut, ShortcutState};

        // ⌘⇧9 (Ctrl+Shift+9 on Windows/Linux) triggers region capture anywhere.
        let hotkey = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Digit9);
        builder = builder.plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, scut, event| {
                    if event.state() == ShortcutState::Pressed && scut == &hotkey {
                        let _ = commands::open_overlay(app);
                    }
                })
                .build(),
        );
    }

    builder
        .on_window_event(|window, event| {
            // Closing the main window hides it instead of quitting, so the tray
            // icon and the global hotkey keep working in the background.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            // Vault + settings live in the per-user app data dir.
            let data_dir = app.path().app_data_dir()?;
            let settings_path = data_dir.join("settings.json");
            let vault = Vault::open(data_dir.join("vault.bin"))
                .map_err(|e| format!("failed to open vault: {e}"))?;
            app.manage(AppState {
                vault: Mutex::new(vault),
                settings_path: settings_path.clone(),
                frozen: Mutex::new(Vec::new()),
                main_was_visible: std::sync::atomic::AtomicBool::new(false),
            });

            // Menu-bar-only app: no dock icon, lives in the status bar.
            #[cfg(target_os = "macos")]
            let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};
                let hotkey = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Digit9);
                let _ = app.global_shortcut().register(hotkey);
            }

            // Tray menu with the favourites pinned (kept live by the ticker).
            let favs = commands::tray_favourites(app.handle());
            let (menu, fav_items) = build_menu(app.handle(), &favs)?;
            build_tray(app.handle(), &menu)?;
            spawn_tray_ticker(app.handle().clone(), fav_items);

            // "Start in tray": launch hidden if the user enabled it.
            if commands::read_settings(&settings_path).start_in_tray {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.hide();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_entries,
            commands::add_otpauth,
            commands::add_manual,
            commands::delete_entry,
            commands::update_labels,
            commands::reorder_entries,
            commands::set_favorite,
            commands::generate_code,
            commands::generate_all,
            commands::decode_uri,
            commands::capture_qr,
            commands::get_settings,
            commands::set_settings,
            commands::report_js_error,
            commands::copy_code,
            commands::start_capture,
            commands::cancel_capture,
            commands::frozen_shot,
            commands::submit_capture,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SnipAuth");
}

const TRAY_ID: &str = "main";
/// Menu ids of favourite rows are this prefix + the entry id.
const FAV_PREFIX: &str = "fav:";

/// (entry id, menu row) for each favourite currently in the tray menu.
type FavItems = Vec<(String, MenuItem<Wry>)>;

/// Build the tray menu: Capture / Favourites / actions / Quit. `favs` is
/// (entry id, "Issuer\tcode") from `commands::tray_favourites`.
fn build_menu(app: &AppHandle, favs: &[(String, String)]) -> tauri::Result<(Menu<Wry>, FavItems)> {
    let capture_i = MenuItem::with_id(
        app,
        "capture",
        "Capture QR code",
        true,
        Some("CmdOrCtrl+Shift+9"),
    )?;
    let fav_label = MenuItem::with_id(app, "fav-label", "Favourites", false, None::<&str>)?;
    let fav_items = favs
        .iter()
        .map(|(id, label)| {
            let item =
                MenuItem::with_id(app, format!("{FAV_PREFIX}{id}"), label, true, None::<&str>)?;
            Ok((id.clone(), item))
        })
        .collect::<tauri::Result<FavItems>>()?;
    let empty = MenuItem::with_id(
        app,
        "fav-empty",
        "Star a code to pin it here",
        false,
        None::<&str>,
    )?;
    let open_i = MenuItem::with_id(app, "open", "Open SnipAuth", true, None::<&str>)?;
    let manual_i = MenuItem::with_id(app, "manual", "Add code manually", true, None::<&str>)?;
    let settings_i = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit SnipAuth", true, Some("CmdOrCtrl+Q"))?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;

    let mut items: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = vec![&capture_i, &fav_label];
    if fav_items.is_empty() {
        items.push(&empty);
    }
    for (_, it) in &fav_items {
        items.push(it);
    }
    items.extend([
        &sep1 as &dyn tauri::menu::IsMenuItem<Wry>,
        &open_i,
        &manual_i,
        &settings_i,
        &sep2,
        &quit_i,
    ]);
    let menu = Menu::with_items(app, &items)?;
    Ok((menu, fav_items))
}

/// Create the menu-bar icon. Left click opens the window; right click (or
/// Control-click) shows the menu.
fn build_tray(app: &AppHandle, menu: &Menu<Wry>) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .menu(menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            match id {
                "capture" => {
                    let _ = commands::open_overlay(app);
                }
                "open" => commands::show_and_navigate(app, "list"),
                "manual" => commands::show_and_navigate(app, "manual"),
                "settings" => commands::show_and_navigate(app, "settings"),
                "quit" => app.exit(0),
                _ => {
                    if let Some(entry_id) = id.strip_prefix(FAV_PREFIX) {
                        commands::copy_entry_code(app, entry_id);
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                commands::show_and_navigate(tray.app_handle(), "list");
            }
        });

    // Monochrome template icon: macOS auto-tints it for light/dark menu bars.
    let tray_icon = tauri::image::Image::from_bytes(include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/icons/tray-template.png"
    )))?;
    tray = tray.icon_templated(tray_icon);
    tray.build(app)?;
    Ok(())
}

/// Once a second, refresh the favourites' codes in the tray menu, rebuilding
/// the menu when the set or order of favourites changed. Menu work happens on
/// the main thread; only plain data crosses the thread boundary.
fn spawn_tray_ticker(app: AppHandle, initial: FavItems) {
    let current = Arc::new(Mutex::new(initial));
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let favs = commands::tray_favourites(&app);
        let current = current.clone();
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Ok(mut cur) = current.lock() else { return };
            let same_ids =
                cur.len() == favs.len() && cur.iter().zip(&favs).all(|((a, _), (b, _))| a == b);
            if same_ids {
                for ((_, item), (_, label)) in cur.iter().zip(&favs) {
                    let _ = item.set_text(label);
                }
            } else if let Ok((menu, items)) = build_menu(&handle, &favs) {
                if let Some(tray) = handle.tray_by_id(TRAY_ID) {
                    if tray.set_menu(Some(menu)).is_ok() {
                        *cur = items;
                    }
                }
            }
        });
    });
}

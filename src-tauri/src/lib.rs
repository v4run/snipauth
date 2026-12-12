//! SnipAuth backend — Tauri app assembly.

mod capture;
mod commands;
mod error;
mod otpauth;
mod totp;
mod vault;

use std::sync::Mutex;
use std::time::Duration;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, Wry,
};

use commands::{AppState, RECENT_SLOTS};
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
                tray_recent_ids: Mutex::new(vec![None; RECENT_SLOTS]),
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

            // Tray recent-code slots (live text updated by the ticker below).
            let recent_items: Vec<MenuItem<Wry>> = (0..RECENT_SLOTS)
                .map(|i| {
                    MenuItem::with_id(
                        app,
                        format!("recent-{i}"),
                        "No codes yet",
                        false,
                        None::<&str>,
                    )
                })
                .collect::<tauri::Result<Vec<_>>>()?;
            build_tray(app.handle(), &recent_items)?;
            spawn_tray_ticker(app.handle().clone(), recent_items);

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

/// Build the system tray icon + menu (Capture / recent codes / actions / Quit).
fn build_tray(app: &tauri::AppHandle, recent_items: &[MenuItem<Wry>]) -> tauri::Result<()> {
    let capture_i = MenuItem::with_id(
        app,
        "capture",
        "Capture QR code",
        true,
        Some("CmdOrCtrl+Shift+9"),
    )?;
    let recent_label = MenuItem::with_id(app, "recent-label", "Recent codes", false, None::<&str>)?;
    let open_i = MenuItem::with_id(app, "open", "Open SnipAuth", true, None::<&str>)?;
    let manual_i = MenuItem::with_id(app, "manual", "Add code manually", true, None::<&str>)?;
    let settings_i = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "Quit SnipAuth", true, Some("CmdOrCtrl+Q"))?;

    let mut items: Vec<&dyn tauri::menu::IsMenuItem<Wry>> = vec![&capture_i, &recent_label];
    for it in recent_items {
        items.push(it);
    }
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    items.push(&sep1);
    items.push(&open_i);
    items.push(&manual_i);
    items.push(&settings_i);
    items.push(&sep2);
    items.push(&quit_i);
    let menu = Menu::with_items(app, &items)?;

    let mut tray = TrayIconBuilder::new()
        .menu(&menu)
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
                    if let Some(idx) = id
                        .strip_prefix("recent-")
                        .and_then(|n| n.parse::<usize>().ok())
                    {
                        commands::copy_recent(app, idx);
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
    tray = tray.icon(tray_icon).icon_as_template(true);
    tray.build(app)?;
    Ok(())
}

/// Update the tray's recent-code slots once a second (menu mutation happens on
/// the main thread; only plain data crosses the thread boundary).
fn spawn_tray_ticker(app: tauri::AppHandle, recent_items: Vec<MenuItem<Wry>>) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let recents = commands::tray_recents(&app);

        // Persist slot -> entry id mapping for click-to-copy.
        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(mut ids) = state.tray_recent_ids.lock() {
                *ids = recents.iter().map(|(_, id)| id.clone()).collect();
            }
        }

        let items = recent_items.clone();
        let _ = app.run_on_main_thread(move || {
            for (i, item) in items.iter().enumerate() {
                if let Some((text, id)) = recents.get(i) {
                    let _ = item.set_text(text);
                    let _ = item.set_enabled(id.is_some());
                }
            }
        });
    });
}

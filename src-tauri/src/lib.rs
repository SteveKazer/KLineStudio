//! K线工坊 / KLineStudio desktop shell.
//!
//! The whole workbench is the web build in `dist-demo`; Rust only owns the
//! window chrome (frameless title bar), single-instance behaviour and the
//! per-platform bundle. Keeping the shell this thin is what makes the port
//! from Electron a week of `npm` work instead of a rewrite.
use tauri::{Manager, WebviewWindow};

/// Window controls for the self-drawn title bar. Called from the page through
/// `window.__TAURI__.core.invoke("kline_window", { action })`.
#[tauri::command]
fn kline_window(window: WebviewWindow, action: String) -> Result<(), String> {
    match action.as_str() {
        "minimize" => window.minimize().map_err(|e| e.to_string()),
        "toggle-maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
            .map_err(|e| e.to_string())
        }
        "close" => window.close().map_err(|e| e.to_string()),
        _ => Ok(()),
    }
}

/// True when the window is maximised, so the button can show the right glyph.
#[tauri::command]
fn kline_is_maximized(window: WebviewWindow) -> bool {
    window.is_maximized().unwrap_or(false)
}

/// Boot the desktop shell. `src/main.rs` is a three-line wrapper so macOS,
/// Windows and Linux share exactly one entry point.
pub fn run() {
    let mut builder = tauri::Builder::default();

    // A second launch must not spawn a window: it would fight over the config
    // directory and look like the user's data vanished. Focus the first one.
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }));

    builder
        .invoke_handler(tauri::generate_handler![kline_window, kline_is_maximized])
        .setup(|app| {
            #[cfg(debug_assertions)]
            if let Some(window) = app.get_webview_window("main") {
                window.open_devtools();
            }
            let _ = app;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start KLineStudio");
}

//! K线工坊 / KLineStudio desktop shell.
//!
//! The whole workbench is the web build in `dist-demo`; Rust only owns the
//! window chrome (frameless title bar), single-instance behaviour and the
//! per-platform bundle. Keeping the shell this thin is what makes the port
//! from Electron a week of `npm` work instead of a rewrite.
use serde::Serialize;
use std::sync::OnceLock;
use std::time::Duration;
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

/// One HTTP answer, in the shape the page's transport already understands.
#[derive(Serialize)]
struct HttpText {
    status: u16,
    body: String,
}

/// Only http(s): the page has no business reading `file://` or a local handle
/// through this bridge.
fn is_public_http_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://")) && !lower.contains('\n')
}

/// Shared client: a warm TLS session is both faster and less suspicious to the
/// quote CDN than a fresh handshake per candle request.
fn http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            // The free endpoints reject the default client fingerprint.
            .user_agent(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            )
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_default()
    })
}

/// GET a URL from the Rust side. The webview cannot do this itself: the quote
/// APIs answer without `Access-Control-Allow-Origin`, so the browser drops the
/// response before the page sees it ("Failed to fetch"). Rust has no
/// same-origin policy, which is the whole point of this command.
#[tauri::command]
async fn kline_http_get(url: String, referer: Option<String>) -> Result<HttpText, String> {
    if !is_public_http_url(&url) {
        return Err("only http(s) URLs are allowed".to_string());
    }
    let mut request = http_client().get(url.trim());
    if let Some(value) = referer.filter(|r| !r.trim().is_empty()) {
        request = request.header(reqwest::header::REFERER, value.trim());
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    // Bytes, not `text()`: some quote endpoints answer in GBK and a strict
    // UTF-8 decode would fail on the Chinese names. The numbers we parse are
    // ASCII either way.
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    Ok(HttpText { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

#[cfg(test)]
mod tests {
    use super::is_public_http_url;

    #[test]
    fn accepts_http_and_https() {
        assert!(is_public_http_url("https://push2his.eastmoney.com/api"));
        assert!(is_public_http_url("http://qt.gtimg.cn/q=sh000001"));
        assert!(is_public_http_url("  HTTPS://web.ifzq.gtimg.cn/x  "));
    }

    #[test]
    fn rejects_other_schemes_and_header_injection() {
        assert!(!is_public_http_url("file:///C:/Windows/win.ini"));
        assert!(!is_public_http_url("javascript:alert(1)"));
        assert!(!is_public_http_url("https://a.test/\r\nX-Evil: 1"));
        assert!(!is_public_http_url(""));
    }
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
        .invoke_handler(tauri::generate_handler![kline_window, kline_is_maximized, kline_http_get])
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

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

/// "portable" (single-file exe) or "installer" (NSIS setup), so the update
/// check can offer the right download. Detection is filesystem-only: the NSIS
/// install always drops `uninstall.exe` next to the app, and the portable exe
/// lives wherever the user put it — no registry reads, no extra crates.
fn app_is_portable() -> bool {
    if !cfg!(windows) {
        return false;
    }
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("uninstall.exe").is_file()))
        .map(|installed| !installed)
        .unwrap_or(true)
}

#[tauri::command]
fn kline_app_kind() -> &'static str {
    if app_is_portable() { "portable" } else { "installer" }
}

/// The folder that holds every scrap of local data (webview storage:
/// localStorage workspaces, drawings, K线库, plus whatever else follows).
///
///  - portable: `<exe目录>\data` — the user asked for the config to travel
///    with the exe, so a USB-stick install keeps everything in one place;
///  - installer: the WebView2 default (`%LOCALAPPDATA%\com.klinestudio.app`),
///    unchanged, so an update never loses the existing workspace.
///
/// The portable folder is selected with the documented `WEBVIEW2_USER_DATA_FOLDER`
/// environment variable; on first run the old default folder is copied over so
/// an upgrade from a previous portable build keeps its data.
fn portable_data_dir() -> Option<std::path::PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?.join("data");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

/// Old default WebView2 user-data folder (`%LOCALAPPDATA%\<identifier>`).
fn legacy_data_dir() -> Option<std::path::PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .map(|base| base.join("com.klinestudio.app"))
}

/// Copy a directory tree file by file (webview storage is a pile of small
/// files; no symlinks to worry about). Existing target files are overwritten.
fn copy_tree(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            std::fs::create_dir_all(&target)?;
            copy_tree(&entry.path(), &target)?;
        } else {
            let _ = std::fs::copy(entry.path(), &target);
        }
    }
    Ok(())
}

/// The path shown in 设置 → 数据, so the user can find (or back up) the data.
#[tauri::command]
fn kline_data_dir() -> String {
    if app_is_portable() {
        return portable_data_dir()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|| "data (next to the exe)".to_string());
    }
    legacy_data_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "default app-data folder".to_string())
}

/// Select the data folder before any webview exists. Windows-only: macOS and
/// Linux builds are always "installer" today.
fn apply_data_dir() {
    if !app_is_portable() {
        return;
    }
    let Some(target) = portable_data_dir() else { return };
    // One-time migration: a previous portable build kept its storage in the
    // default location; carry it along so an upgrade looks seamless.
    let webview_dir = target.join("EBWebView");
    if !webview_dir.exists() {
        if let Some(old) = legacy_data_dir().map(|p| p.join("EBWebView")) {
            if old.is_dir() {
                let _ = std::fs::create_dir_all(&webview_dir);
                let _ = copy_tree(&old, &webview_dir);
            }
        }
    }
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &target);
}

/// One HTTP answer, in the shape the page's transport already understands.
#[derive(Serialize)]
struct HttpText {
    status: u16,
    status_text: String,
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
    let status_text = response.status().canonical_reason().unwrap_or("").to_string();
    // Bytes, not `text()`: some quote endpoints answer in GBK and a strict
    // UTF-8 decode would fail on the Chinese names. The numbers we parse are
    // ASCII either way.
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    Ok(HttpText { status, status_text, body: String::from_utf8_lossy(&bytes).into_owned() })
}

/// Any method, any headers, optional body — what WebDAV needs (PROPFIND, PUT,
/// `Authorization`) and what `fetch` cannot do from a webview: the server's
/// `Access-Control-Allow-Origin` would have to include this app's origin, and
/// WebDAV servers never do. Rust has no same-origin policy.
#[tauri::command]
async fn kline_http_request(
    url: String,
    method: Option<String>,
    headers: Option<std::collections::HashMap<String, String>>,
    body: Option<String>,
) -> Result<HttpText, String> {
    if !is_public_http_url(&url) {
        return Err("only http(s) URLs are allowed".to_string());
    }
    let verb = parse_method(method.as_deref().unwrap_or("GET"))?;
    let mut request = http_client().request(verb, url.trim());
    for (name, value) in headers.unwrap_or_default() {
        let header = reqwest::header::HeaderName::from_bytes(name.trim().as_bytes())
            .map_err(|_| format!("bad header name: {name}"))?;
        // `from_str` rejects CR/LF, so a header can never smuggle a new request.
        let value = reqwest::header::HeaderValue::from_str(value.trim())
            .map_err(|_| format!("bad header value for {name}"))?;
        request = request.header(header, value);
    }
    if let Some(text) = body {
        request = request.body(text);
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let status_text = response.status().canonical_reason().unwrap_or("").to_string();
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    Ok(HttpText { status, status_text, body: String::from_utf8_lossy(&bytes).into_owned() })
}

/// WebDAV verbs are rare enough that `reqwest`'s parser is the only place they
/// get validated; uppercase first so `propfind` works too.
fn parse_method(verb: &str) -> Result<reqwest::Method, String> {
    let upper = verb.trim().to_ascii_uppercase();
    if upper.is_empty() || upper.len() > 24 {
        return Err(format!("unsupported method: {verb}"));
    }
    reqwest::Method::from_bytes(upper.as_bytes()).map_err(|_| format!("unsupported method: {verb}"))
}

#[cfg(test)]
mod tests {
    use super::{is_public_http_url, parse_method};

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

    #[test]
    fn parses_webdav_verbs() {
        // PROPFIND is not in the standard method list, so it must survive.
        assert_eq!(parse_method("propfind").unwrap().as_str(), "PROPFIND");
        assert_eq!(parse_method(" PUT ").unwrap().as_str(), "PUT");
        assert_eq!(parse_method("GET").unwrap().as_str(), "GET");
        assert!(parse_method("").is_err());
        assert!(parse_method("BAD METHOD").is_err());
    }
}

/// Boot the desktop shell. `src/main.rs` is a three-line wrapper so macOS,
/// Windows and Linux share exactly one entry point.
pub fn run() {
    // Must happen before the webview environment is created: WebView2 reads
    // WEBVIEW2_USER_DATA_FOLDER once per process.
    apply_data_dir();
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
    // About-page links go to the system browser (see capabilities/default.json).
    builder = builder.plugin(tauri_plugin_opener::init());

    builder
        .invoke_handler(tauri::generate_handler![
            kline_window,
            kline_is_maximized,
            kline_app_kind,
            kline_data_dir,
            kline_http_get,
            kline_http_request
        ])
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

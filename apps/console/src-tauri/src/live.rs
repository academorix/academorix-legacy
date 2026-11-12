//! The live streams' WebSocket (presence, live tables, messages, Live Boards), opened by the
//! shell instead of the page.
//!
//! A webview's `WebSocket` cannot send an `Authorization` header, and the app's session is a
//! bearer token, not a cookie. A general-purpose WebSocket bridge would do, but it would also
//! connect anywhere, outside the page's CSP: a way out for a token read with `auth_get_token`.
//! So the page gets three narrow commands instead (`main` window only, `capabilities/default.json`):
//!
//! * `live_connect(url, on_message)` connects only to this build's API: the `ws(s)://` origins
//!   its CSP names next to their `http(s)://` twin (`tauri.conf.json`, `scripts/tauri-config.mjs`),
//!   `wss` only (plain `ws` on localhost). The shell adds the session token to the handshake
//!   itself, from the keychain; the page passes no header and no token.
//! * `live_send(id, text)` and `live_close(id)` for a connection the page opened.
//!
//! Frames reach the page as `{ "type": "Text", "data": … }` and `{ "type": "Close" }`. Nothing
//! is logged: a URL's path can name a record.
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};

use futures_util::stream::SplitSink;
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::header::{HeaderValue, AUTHORIZATION};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};
use url::Url;

use crate::auth::{current_token, SessionCache};

type Writer = SplitSink<WebSocketStream<MaybeTlsStream<TcpStream>>, Message>;

/// The page's open connections, by id.
#[derive(Default)]
pub struct LiveSockets {
  next: AtomicU32,
  open: Mutex<HashMap<u32, Writer>>,
}

/// At most this many at once: the console opens a handful (presence, changes, messages, a board).
const MAX_OPEN: usize = 16;

fn origin_of(url: &Url) -> Option<String> {
  let host = url.host_str()?;
  Some(match url.port() {
    Some(port) => format!("{}://{host}:{port}", url.scheme()),
    None => format!("{}://{host}", url.scheme()),
  })
}

/// The WebSocket origins a CSP allows that are the API's: a `ws(s)://` source of `connect-src`
/// whose `http(s)://` twin is listed too (the dev server's own `ws://` reload socket has none).
pub fn api_ws_origins(csp: &str) -> Vec<String> {
  let sources: Vec<&str> = csp
    .split(';')
    .map(str::trim)
    .find_map(|d| d.strip_prefix("connect-src"))
    .map(|d| d.split_whitespace().collect())
    .unwrap_or_default();
  sources
    .iter()
    .filter_map(|s| {
      let twin = if let Some(rest) = s.strip_prefix("wss://") {
        format!("https://{rest}")
      } else if let Some(rest) = s.strip_prefix("ws://") {
        format!("http://{rest}")
      } else {
        return None;
      };
      sources.contains(&twin.as_str()).then(|| (*s).to_string())
    })
    .collect()
}

/// The URL the shell may connect to, or why not: one of the API's WebSocket origins, `wss`
/// (plain `ws` only on localhost), no credentials, no fragment.
pub fn live_url(raw: &str, allowed: &[String]) -> Result<Url, String> {
  let url = Url::parse(raw).map_err(|_| "not a url".to_string())?;
  let host = url.host_str().unwrap_or("");
  let local = url.scheme() == "ws" && (host == "localhost" || host == "127.0.0.1");
  if !(url.scheme() == "wss" || local) {
    return Err("live streams connect over wss".into());
  }
  if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
    return Err("not a live stream address".into());
  }
  match origin_of(&url) {
    Some(origin) if allowed.iter().any(|a| a.trim_end_matches('/') == origin) => Ok(url),
    _ => Err("live streams connect to the Academorix API only".into()),
  }
}

fn allowed_origins(app: &AppHandle) -> Vec<String> {
  app
    .config()
    .app
    .security
    .csp
    .as_ref()
    .map(|csp| api_ws_origins(&csp.to_string()))
    .unwrap_or_default()
}

/// Opens a live stream to the API with the session token on the handshake. Answers its id.
#[tauri::command]
pub async fn live_connect(
  app: AppHandle,
  sockets: State<'_, LiveSockets>,
  cache: State<'_, SessionCache>,
  url: String,
  on_message: Channel<serde_json::Value>,
) -> Result<u32, String> {
  let url = live_url(&url, &allowed_origins(&app))?;
  let token = current_token(&cache)?.ok_or_else(|| "not signed in".to_string())?;
  if sockets.open.lock().await.len() >= MAX_OPEN {
    return Err("too many live streams".into());
  }
  let mut request = url.as_str().into_client_request().map_err(|_| "not a live stream address".to_string())?;
  let mut bearer = HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| "not a session token".to_string())?;
  bearer.set_sensitive(true);
  request.headers_mut().insert(AUTHORIZATION, bearer);
  // The error's text can carry the address: the page gets a plain refusal.
  let (stream, _) = connect_async(request).await.map_err(|_| "the live stream could not connect".to_string())?;
  let (write, mut read) = stream.split();
  let id = sockets.next.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
  sockets.open.lock().await.insert(id, write);
  let handle = app.clone();
  tauri::async_runtime::spawn(async move {
    while let Some(frame) = read.next().await {
      match frame {
        Ok(Message::Text(text)) => {
          if on_message.send(json!({ "type": "Text", "data": text.to_string() })).is_err() {
            break;
          }
        }
        Ok(Message::Close(_)) | Err(_) => break,
        // Ping / Pong are answered by the transport; the streams speak JSON text only.
        Ok(_) => {}
      }
    }
    if let Some(sockets) = handle.try_state::<LiveSockets>() {
      sockets.open.lock().await.remove(&id);
    }
    let _ = on_message.send(json!({ "type": "Close" }));
  });
  Ok(id)
}

/// Sends one text frame on a connection the page opened.
#[tauri::command]
pub async fn live_send(sockets: State<'_, LiveSockets>, id: u32, text: String) -> Result<(), String> {
  match sockets.open.lock().await.get_mut(&id) {
    Some(write) => write.send(Message::Text(text.into())).await.map_err(|_| "the live stream is closed".to_string()),
    None => Err("the live stream is closed".into()),
  }
}

/// Closes a connection the page opened (a no-op when it is already gone).
#[tauri::command]
pub async fn live_close(sockets: State<'_, LiveSockets>, id: u32) -> Result<(), String> {
  if let Some(mut write) = sockets.open.lock().await.remove(&id) {
    let _ = write.send(Message::Close(None)).await;
  }
  Ok(())
}

/// TLS for `wss://`: `rustls` needs a process-wide crypto provider before the first handshake.
pub fn init() {
  if rustls::crypto::CryptoProvider::get_default().is_none() {
    let _ = rustls::crypto::ring::default_provider().install_default();
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  const DEV: &str = "default-src 'self'; connect-src 'self' http://localhost:4000 ws://localhost:4000 ws://localhost:3200; img-src 'self' data: https:";
  const PROD: &str = "default-src 'self'; connect-src 'self' https://api.academorix.com wss://api.academorix.com; img-src 'self' data: https:; font-src 'self' data:";

  #[test]
  fn only_the_api_s_socket_origin_is_taken_from_the_csp() {
    assert_eq!(api_ws_origins(PROD), vec!["wss://api.academorix.com".to_string()]);
    // The dev server's reload socket (`ws://localhost:3200`) has no http twin: not the API.
    assert_eq!(api_ws_origins(DEV), vec!["ws://localhost:4000".to_string()]);
    assert!(api_ws_origins("default-src 'self'").is_empty());
    assert!(api_ws_origins("connect-src 'self' wss://evil.example").is_empty());
    assert!(api_ws_origins("").is_empty());
  }

  #[test]
  fn live_streams_connect_to_the_api_only() {
    let allowed = api_ws_origins(PROD);
    for ok in [
      "wss://api.academorix.com/presence",
      "wss://api.academorix.com/studio/sync/brd_1",
      "wss://api.academorix.com/live/changes?since=1",
    ] {
      assert!(live_url(ok, &allowed).is_ok(), "{ok}");
    }
    for bad in [
      "wss://evil.example/presence",
      "wss://api.academorix.com.evil.example/presence",
      "wss://evil.example/?x=wss://api.academorix.com",
      "wss://api.academorix.com@evil.example/presence",
      "wss://user:pw@api.academorix.com/presence",
      "wss://api.academorix.com:8443/presence",
      "ws://api.academorix.com/presence",
      "https://api.academorix.com/presence",
      "wss://api.academorix.com/presence#frag",
      "ws://localhost:4000/presence",
      "not a url",
      "",
    ] {
      assert!(live_url(bad, &allowed).is_err(), "{bad}");
    }
    // Nothing is allowed when the CSP names no API.
    assert!(live_url("wss://api.academorix.com/presence", &[]).is_err());
  }

  #[test]
  fn plain_ws_is_for_the_local_api_only() {
    let allowed = api_ws_origins(DEV);
    assert!(live_url("ws://localhost:4000/presence", &allowed).is_ok());
    assert!(live_url("ws://localhost:3200/", &allowed).is_err());
    assert!(live_url("ws://192.168.1.5:4000/presence", &allowed).is_err());
  }
}

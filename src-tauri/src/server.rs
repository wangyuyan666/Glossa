//! 本地取词监听。
//!
//! 只绑 `127.0.0.1`，不对外暴露。PopClip 扩展用 shell script action 打 `POST /lookup`。
//!
//! 用本地端口而不是 `glossa://` deep link 的原因：macOS 不支持运行时注册 URL scheme，
//! deep link 只有安装到 `/Applications` 的打包 .app 才能测，`tauri dev` 下无法调试。

use anyhow::Result;
use axum::extract::{Form, Query, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::Router;
use serde::Deserialize;
use tauri::AppHandle;

use crate::windows::{self, LookupPayload};

#[derive(Deserialize)]
pub struct LookupParams {
    /// 选中的文本。
    q: String,
    /// 选中文本所在的上下文，阶段二取词层才会带。
    #[serde(default)]
    context: Option<String>,
}

pub fn spawn(app: AppHandle, port: u16) {
    tauri::async_runtime::spawn(async move {
        if let Err(e) = serve(app, port).await {
            eprintln!("[server] 取词监听启动失败（端口 {port} 可能被占用）: {e}");
        }
    });
}

async fn serve(app: AppHandle, port: u16) -> Result<()> {
    let router = Router::new()
        .route("/ping", get(|| async { "Glossa" }))
        .route("/lookup", get(lookup_get).post(lookup_post))
        .with_state(app);

    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    eprintln!("[server] 取词监听已启动: http://127.0.0.1:{port}/lookup");
    axum::serve(listener, router).await?;
    Ok(())
}

async fn lookup_get(
    State(app): State<AppHandle>,
    Query(params): Query<LookupParams>,
) -> (StatusCode, &'static str) {
    handle(&app, params).await
}

async fn lookup_post(
    State(app): State<AppHandle>,
    Form(params): Form<LookupParams>,
) -> (StatusCode, &'static str) {
    handle(&app, params).await
}

async fn handle(app: &AppHandle, params: LookupParams) -> (StatusCode, &'static str) {
    let text = params.q.trim().to_string();
    if text.is_empty() {
        return (StatusCode::BAD_REQUEST, "empty selection");
    }

    // 记下触发时的前台应用，查完按 Esc 可直接切回原应用；
    // 同时在唤起主窗口之前，若已有辅助功能权限，顺手走 AX 补全所在原句上下文。
    let frontmost_pid = if !crate::capture::is_self_frontmost() {
        let pid = crate::capture::frontmost_app_pid();
        crate::state::set_previous_app(app, pid);
        pid
    } else {
        None
    };

    let mut context = params.context.filter(|c| !c.trim().is_empty());
    if context.is_none() && frontmost_pid.is_some() {
        let text_for_ax = text.clone();
        context = tokio::task::spawn_blocking(move || {
            crate::capture::capture_context_for(&text_for_ax, frontmost_pid)
        })
        .await
        .ok()
        .flatten();
    }

    let payload = LookupPayload { text, context };

    // 前端可能还没挂上监听（冷启动首次查询），先存一份供其挂载后主动取。
    crate::state::set_pending_lookup(app, payload.clone());

    match windows::present(app, &payload) {
        Ok(()) => (StatusCode::OK, "ok"),
        Err(e) => {
            eprintln!("[server] 唤起主窗口失败: {e}");
            (StatusCode::INTERNAL_SERVER_ERROR, "failed")
        }
    }
}

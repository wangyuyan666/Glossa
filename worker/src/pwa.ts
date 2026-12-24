export const MANIFEST_JSON = JSON.stringify(
  {
    name: "Glossa",
    short_name: "Glossa",
    description: "Glossa 云端查询历史与生词本",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#4b60e8",
    icons: [],
  },
  null,
  2,
);

export const PWA_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="theme-color" content="#4b60e8" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <title>Glossa</title>
  <style>
    :root {
      --bg: #ffffff;
      --bg-page: #f6f7f9;
      --bg-sunken: #f4f5f7;
      --bg-hover: #eef0f4;

      --fg: #16181d;
      --fg-muted: #6b7280;
      --fg-faint: #9aa0aa;

      --border: #e5e7eb;
      --border-strong: #d5d8de;

      --accent: #4b60e8;
      --accent-hover: #3f52d3;
      --accent-soft: #eef1fe;
      --danger: #d63c31;
      --danger-soft: #fdefee;
      --ok: #1f8a54;
      --ok-soft: #edf8f2;
      --warn: #b25e09;
      --warn-soft: #fdf4e7;
      --tint-amber: #f6efe0;
      --tint-purple: #f1eefc;

      --radius-sm: 6px;
      --radius: 10px;
      --radius-lg: 14px;
      --control-h: 34px;

      --shadow-sm: 0 1px 2px rgba(16, 24, 40, 0.05);
      --shadow: 0 6px 20px rgba(16, 24, 40, 0.07);

      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC",
        "Microsoft YaHei", sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: var(--fg);
      background: var(--bg-page);
      -webkit-font-smoothing: antialiased;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #1f2126;
        --bg-page: #16171a;
        --bg-sunken: #272a30;
        --bg-hover: #2e3138;

        --fg: #e9eaee;
        --fg-muted: #9aa0aa;
        --fg-faint: #7c828d;

        --border: #33363d;
        --border-strong: #43474f;

        --accent: #7d8dff;
        --accent-hover: #93a1ff;
        --accent-soft: #23273a;
        --danger: #f0776b;
        --danger-soft: #33262a;
        --ok: #5cc98e;
        --ok-soft: #1e2f2a;
        --warn: #e0a558;
        --warn-soft: #322a1f;
        --tint-amber: #302a20;
        --tint-purple: #292739;

        --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.3);
        --shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      }
    }

    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      height: 100%;
      height: 100dvh;
      width: 100%;
      margin: 0;
      overflow: hidden;
      background: var(--bg-page);
      color: var(--fg);
      touch-action: manipulation;
    }

    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font: inherit;
      font-weight: 500;
      color: inherit;
      padding: 6px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--bg);
      box-shadow: var(--shadow-sm);
      cursor: pointer;
      transition: background 0.12s, border-color 0.12s, color 0.12s;
    }
    button:hover:not(:disabled) { background: var(--bg-hover); border-color: var(--border-strong); }
    button:disabled { opacity: 0.45; cursor: default; box-shadow: none; }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    button.primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
    button.plain {
      padding: 4px;
      border-color: transparent;
      background: transparent;
      box-shadow: none;
      color: var(--fg-muted);
    }
    button.plain:hover:not(:disabled) { background: var(--bg-hover); color: var(--fg); }

    .icon { width: 16px; height: 16px; flex: none; }
    .is-spinning .icon { animation: spin 0.7s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* ---- 登录页 ---- */
    .login-wrap {
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .login-card {
      width: 100%;
      max-width: 380px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 24px;
      box-shadow: var(--shadow);
    }
    .login-card h1 { margin: 0 0 6px; font-size: 20px; font-weight: 650; }
    .login-card p { margin: 0 0 16px; color: var(--fg-muted); font-size: 13px; }
    .login-card input {
      width: 100%;
      height: 38px;
      padding: 0 12px;
      font: inherit;
      color: inherit;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      margin-bottom: 12px;
    }
    .login-card input:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 3px var(--accent-soft);
    }
    .login-card .primary { width: 100%; height: 38px; }
    .login-err { color: var(--danger); font-size: 12.5px; margin: 10px 0 0; min-height: 18px; }

    /* ---- 主框架：左历史栏 + 右详情区（与桌面端主窗口一致） ---- */
    .app {
      display: grid;
      grid-template-columns: 260px minmax(0, 1fr);
      height: 100%;
      height: 100dvh;
      width: 100%;
      background: var(--bg-page);
    }

    .sidebar {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      border-right: 1px solid var(--border);
      background: var(--bg-page);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 16px 12px 12px 14px;
    }
    .brand__logo {
      width: 32px;
      height: 32px;
      border-radius: 9px;
      background: linear-gradient(135deg, #4b60e8, #6c7ff2);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 16px;
      flex: none;
      box-shadow: var(--shadow-sm);
    }
    .brand__text { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; flex: 1; }
    .brand__name { font-size: 16px; font-weight: 650; letter-spacing: 0.2px; }
    .brand__tagline { color: var(--fg-muted); font-size: 11.5px; }
    .brand__actions { display: flex; align-items: center; gap: 2px; }

    .sidebar__search { padding: 0 12px 8px; }
    .field {
      display: flex;
      align-items: center;
      gap: 8px;
      height: var(--control-h);
      padding: 0 8px 0 10px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
    }
    .field:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .field input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 13px;
      padding: 0;
    }
    .field input:focus { outline: none; }
    .field__icon { color: var(--fg-faint); flex: none; }

    .sidebar__tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      margin: 0 12px 8px;
      padding: 3px;
      border-radius: var(--radius);
      background: var(--bg-sunken);
    }
    .sidebar__tab {
      justify-content: center;
      padding: 4px 8px;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      box-shadow: none;
      color: var(--fg-muted);
      font-size: 12.5px;
      font-weight: 500;
    }
    .sidebar__tab:hover:not(:disabled) { background: transparent; color: var(--fg); }
    .sidebar__tab.is-active { background: var(--bg); color: var(--fg); box-shadow: var(--shadow-sm); }
    .sidebar__tab-icon { width: 13px; height: 13px; color: var(--warn); }

    .sidebar__list { flex: 1; overflow-y: auto; padding: 0 8px 12px; -webkit-overflow-scrolling: touch; }
    .sidebar__empty { padding: 28px 12px; color: var(--fg-muted); font-size: 13px; text-align: center; }

    .sidebar__group {
      position: sticky;
      top: 0;
      z-index: 1;
      margin: 0;
      padding: 8px 6px 4px;
      background: var(--bg-page);
      color: var(--fg-faint);
      font-size: 12px;
      font-weight: 600;
    }
    .sidebar__items { margin: 0 0 4px; padding: 0; list-style: none; }

    .entry { position: relative; border-radius: var(--radius); }
    .entry:hover { background: var(--bg-hover); }
    .entry--active { background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--accent); }
    .entry__main {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px 10px;
      border: none;
      border-radius: var(--radius);
      background: transparent;
      box-shadow: none;
      font-weight: 400;
      text-align: left;
    }
    .entry__main:hover:not(:disabled) { background: transparent; border-color: transparent; }
    .entry__head { align-self: stretch; display: flex; align-items: center; gap: 5px; }
    .entry__word {
      flex: 1;
      min-width: 0;
      font-weight: 600;
      font-size: 13.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .entry__star { flex: none; width: 12px; height: 12px; color: var(--warn); }
    .entry__eudic { flex: none; width: 12px; height: 12px; color: var(--ok); }
    .entry__row { align-self: stretch; display: flex; align-items: baseline; gap: 8px; }
    .entry__sense {
      flex: 1;
      min-width: 0;
      font-size: 12px;
      color: var(--fg-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .entry__meta { flex: none; font-size: 11px; color: var(--fg-faint); }

    /* ---- 右侧详情区 ---- */
    .workspace {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      padding: 14px 16px 14px 14px;
      gap: 10px;
      background: var(--bg-page);
    }

    .mobile-bar {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex: none;
      padding: calc(8px + env(safe-area-inset-top)) 12px 8px;
      border-bottom: 1px solid var(--border);
      background: var(--bg);
    }
    .mobile-bar__back {
      height: 36px;
      padding: 0 10px 0 6px;
      border: none;
      background: transparent;
      box-shadow: none;
      color: var(--accent);
      font-size: 15px;
      font-weight: 500;
    }
    .mobile-bar__back:hover:not(:disabled) { background: var(--bg-hover); }
    .mobile-bar__title {
      flex: 1;
      min-width: 0;
      text-align: center;
      font-size: 15px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      padding-right: 48px;
    }

    .surface {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 0;
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      background: var(--bg);
      box-shadow: var(--shadow-sm);
      overflow: hidden;
    }

    .lookup {
      flex: 1;
      min-width: 0;
      overflow-y: auto;
      overflow-x: hidden;
      -webkit-overflow-scrolling: touch;
      padding: 20px 24px 28px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      overflow-wrap: anywhere;
    }
    .lookup__empty {
      margin: auto;
      color: var(--fg-muted);
      font-size: 13.5px;
      text-align: center;
      padding: 24px;
    }

    .result__head { display: flex; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
    .result__title {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: 21px;
      font-weight: 650;
      line-height: 1.35;
      letter-spacing: 0.1px;
      word-break: break-word;
    }
    .result__actions { display: flex; align-items: center; gap: 4px; flex: none; margin-top: 2px; }

    .speak {
      padding: 4px;
      border-color: transparent;
      background: transparent;
      box-shadow: none;
      color: var(--fg-muted);
      vertical-align: -3px;
    }
    .speak:hover:not(:disabled) { border-color: var(--border); background: var(--bg-hover); color: var(--fg); }
    .speak--on { color: var(--accent); }
    .speak--star { color: var(--warn); }
    .speak--inline { margin-left: 6px; padding: 3px; }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: none;
      padding: 3px 10px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--bg-sunken);
      color: var(--fg-muted);
      font-size: 12px;
      white-space: nowrap;
    }
    .badge::before {
      content: "";
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ok);
    }
    .badge--count { background: var(--warn-soft); color: var(--warn); border-color: transparent; }
    .badge--count::before { display: none; }

    .result__context {
      margin: -4px 0 0;
      padding: 8px 12px;
      border-left: 3px solid var(--border-strong);
      border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
      background: var(--bg-sunken);
      color: var(--fg-muted);
      font-size: 13px;
      line-height: 1.6;
      word-break: break-word;
    }
    .result__context-mark {
      padding: 0 3px;
      border-radius: 3px;
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }

    /* ---- 释义卡片（与 ExplanationCard.tsx 一致） ---- */
    .card { display: flex; flex-direction: column; gap: 12px; }
    .card--raw { white-space: pre-wrap; word-break: break-word; font-size: 12px; color: var(--fg-muted); margin: 0; }

    .panel {
      --tone: var(--border-strong);
      --tone-soft: var(--bg);
      margin: 0;
      padding: 11px 14px;
      border: 1px solid var(--border);
      border-left: 3px solid var(--tone);
      border-radius: var(--radius);
      background: var(--tone-soft);
    }
    .panel--danger { --tone: var(--danger); --tone-soft: var(--danger-soft); }
    .panel--ok { --tone: var(--ok); --tone-soft: var(--ok-soft); }
    .panel--accent { --tone: var(--accent); --tone-soft: var(--bg); }
    .panel--plain .panel__head { color: var(--fg-muted); }

    .panel__head {
      display: flex;
      align-items: center;
      gap: 7px;
      margin: 0 0 7px;
      color: var(--tone);
      font-size: 13px;
      font-weight: 600;
    }
    .panel > :last-child { margin-bottom: 0; }

    .card__meta { display: flex; gap: 10px; margin: 0; color: var(--fg-muted); font-size: 13px; }
    .card__pos { font-style: italic; }
    .card__sense { margin: 0; font-size: 15px; font-weight: 500; }
    .card__why { margin: 6px 0 0; color: var(--fg-muted); font-size: 13px; }

    .card__collocations {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 10px 0 0;
      padding: 0;
      list-style: none;
    }
    .card__collocations li {
      padding: 2px 10px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--bg);
      font-size: 12px;
    }

    .card__grammar-issue { margin: 0; color: var(--fg-muted); font-size: 13px; }
    .card__grammar-fix { margin: 6px 0 0; font-size: 15px; font-weight: 600; word-break: break-word; }

    .rows {
      display: flex;
      flex-direction: column;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      overflow: hidden;
    }
    .rows li {
      display: flex;
      align-items: baseline;
      gap: 12px;
      padding: 7px 10px;
      border-bottom: 1px solid var(--border);
    }
    .rows li:last-child { border-bottom: none; }
    .rows__term {
      flex: none;
      width: 140px;
      padding: 1px 8px;
      border-radius: var(--radius-sm);
      background: var(--accent-soft);
      color: var(--accent);
      font-size: 12px;
      font-weight: 600;
      word-break: break-word;
    }
    .rows__note { flex: 1; min-width: 0; color: var(--fg-muted); font-size: 13px; }

    .keygrid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 10px;
      margin: 8px 0 0;
    }
    .keycard { padding: 9px 11px; border: 1px solid var(--border); border-radius: var(--radius-sm); }
    .keycard:nth-child(4n + 1) { background: var(--accent-soft); }
    .keycard:nth-child(4n + 2) { background: var(--tint-purple); }
    .keycard:nth-child(4n + 3) { background: var(--tint-amber); }
    .keycard:nth-child(4n) { background: var(--ok-soft); }
    .keycard__term { margin: 0; font-size: 14px; font-weight: 600; word-break: break-word; }
    .keycard__note { margin: 4px 0 0; color: var(--fg-muted); font-size: 12.5px; }

    .card__english { margin: 0; font-size: 17px; font-weight: 600; line-height: 1.5; word-break: break-word; }
    .card__alternatives {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
    .card__alternatives li {
      padding: 7px 10px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--bg-sunken);
    }
    .card__alt-text { margin: 0; font-size: 14px; }
    .card__alt-when { margin: 2px 0 0; color: var(--fg-muted); font-size: 12.5px; }

    .card__example-en { margin: 0; font-size: 14px; }
    .card__example-zh { margin: 3px 0 0; color: var(--fg-muted); font-size: 13px; }

    /* ---- 追问记录 ---- */
    .turns-divider {
      height: 1px;
      background: var(--border);
      margin: 4px 0;
    }
    .turn { font-size: 14px; }
    .turn--user {
      align-self: flex-end;
      max-width: 85%;
      padding: 7px 12px;
      border-radius: 14px 14px 4px 14px;
      background: var(--accent);
      color: #fff;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .turn--assistant {
      color: var(--fg);
      line-height: 1.65;
      word-break: break-word;
    }
    .turn--assistant > :first-child { margin-top: 0; }
    .turn--assistant > :last-child { margin-bottom: 0; }
    .turn--assistant p { margin: 0 0 8px; }
    .turn--assistant ul,
    .turn--assistant ol { margin: 4px 0 10px; padding-left: 20px; }
    .turn--assistant li { margin: 3px 0; }
    .turn--assistant h1,
    .turn--assistant h2,
    .turn--assistant h3,
    .turn--assistant h4 { margin: 12px 0 6px; font-size: 14.5px; font-weight: 650; }
    .turn--assistant blockquote {
      margin: 6px 0 10px;
      padding: 6px 12px;
      border-left: 3px solid var(--border-strong);
      background: var(--bg-sunken);
      color: var(--fg-muted);
      border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
    }
    .turn--assistant pre {
      margin: 6px 0 10px;
      padding: 10px 12px;
      background: var(--bg-sunken);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      overflow-x: auto;
      font-size: 12.5px;
      line-height: 1.5;
    }
    .turn--assistant code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.9em;
      background: var(--bg-sunken);
      padding: 1px 4px;
      border-radius: 4px;
    }
    .turn--assistant pre code { background: transparent; padding: 0; }
    .turn--assistant hr { border: none; border-top: 1px solid var(--border); margin: 10px 0; }
    .turn--assistant strong { font-weight: 650; color: var(--fg); }
    .turn__actions { display: flex; align-items: center; gap: 4px; margin-top: 6px; }
    .turn__actions .speak { margin-left: 0; }

    .hidden { display: none !important; }

    /* ---- 移动端自适应：原生感列表 → 详情切换，防横向溢出与 Safari 缩放 ---- */
    @media (max-width: 720px) {
      .app { grid-template-columns: minmax(0, 1fr); }
      .app.is-detail .sidebar { display: none; }
      .app:not(.is-detail) .workspace { display: none; }

      .sidebar {
        border-right: none;
        padding-top: env(safe-area-inset-top);
      }
      .brand { padding: 14px 14px 10px; }
      .brand__actions button.plain { width: 38px; height: 38px; }
      .sidebar__search { padding: 0 14px 10px; }
      .field { height: 40px; border-radius: 10px; }
      .field input,
      .login-card input { font-size: 16px; }
      .sidebar__tabs { margin: 0 14px 10px; padding: 3px; }
      .sidebar__tab { height: 34px; font-size: 14px; }
      .sidebar__list { padding: 0 10px calc(16px + env(safe-area-inset-bottom)); }
      .sidebar__group { padding: 10px 8px 6px; font-size: 12.5px; }
      .entry { margin-bottom: 2px; }
      .entry__main { padding: 11px 12px; gap: 4px; }
      .entry__word { font-size: 15.5px; }
      .entry__sense { font-size: 13px; }
      .entry__meta { font-size: 11.5px; }

      .mobile-bar { display: flex; }
      .workspace { padding: 0; gap: 0; background: var(--bg); }
      .surface { border: none; border-radius: 0; box-shadow: none; }
      .lookup {
        padding: 16px 16px calc(28px + env(safe-area-inset-bottom));
        gap: 14px;
      }
      .result__head { flex-direction: column; align-items: stretch; gap: 8px; }
      .result__title { font-size: 20px; line-height: 1.35; }
      .result__actions { margin-top: 0; flex-wrap: wrap; gap: 6px; }
      .result__actions .speak { width: 34px; height: 34px; padding: 0; border-radius: 8px; background: var(--bg-sunken); }
      .panel { padding: 12px 14px; }
      .card__sense { font-size: 15.5px; }
      .card__english { font-size: 16.5px; }
      .keygrid { grid-template-columns: minmax(0, 1fr); }
      .rows li { flex-direction: column; gap: 4px; padding: 9px 10px; }
      .rows__term { width: auto; }
      .turn--user { max-width: 90%; font-size: 14.5px; }
      .turn--assistant { font-size: 14.5px; }
    }
  </style>
</head>
<body>
  <div id="loginView" class="login-wrap hidden">
    <div class="login-card">
      <h1>Glossa</h1>
      <p>输入 Sync Token 查看云端同步的查询历史与生词本。</p>
      <input id="tokenInput" type="password" placeholder="Sync Token" autocomplete="current-password" />
      <button id="loginBtn" class="primary" type="button">连接</button>
      <div id="loginErr" class="login-err"></div>
    </div>
  </div>

  <div id="appView" class="app hidden">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand__logo">G</div>
        <div class="brand__text">
          <span class="brand__name">Glossa</span>
          <span id="brandStats" class="brand__tagline">云端历史 · 生词本</span>
        </div>
        <div class="brand__actions">
          <button id="refreshBtn" class="plain" type="button" title="刷新列表" aria-label="刷新列表">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
          </button>
          <button id="logoutBtn" class="plain" type="button" title="退出登录" aria-label="退出登录">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          </button>
        </div>
      </div>

      <div class="sidebar__search">
        <div class="field">
          <svg class="icon field__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="searchInput" type="search" placeholder="搜索历史记录" />
        </div>
      </div>

      <div class="sidebar__tabs" role="tablist">
        <button id="tabAll" class="sidebar__tab is-active" type="button" role="tab">全部</button>
        <button id="tabVocab" class="sidebar__tab" type="button" role="tab">
          <svg class="sidebar__tab-icon" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          生词本
        </button>
      </div>

      <div id="sidebarList" class="sidebar__list"></div>
    </aside>

    <main class="workspace">
      <div class="mobile-bar">
        <button id="backBtn" class="mobile-bar__back" type="button">
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          返回
        </button>
        <span id="mobileTitle" class="mobile-bar__title"></span>
      </div>
      <div class="surface">
        <div id="detailPane" class="lookup">
          <p class="lookup__empty">在左侧选择一条查询记录查看详情。</p>
        </div>
      </div>
    </main>
  </div>

  <script>
    const TOKEN_KEY = "glossa_sync_token";
    let token = localStorage.getItem(TOKEN_KEY) || "";
    let starredOnly = false;
    let items = [];
    let selectedId = null;
    let currentDetail = null;
    let searchTimer = null;

    const $ = (id) => document.getElementById(id);

    const ICONS = {
      speaker: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
      starOutline: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
      starFilled: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
      book: '<svg class="entry__eudic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
      copy: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
      fix: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
      translate: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>',
      structure: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
      key: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
      swap: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
      quote: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>',
    };

    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    function renderInlineMd(raw) {
      const codeSpans = [];
      let s = esc(raw).replace(/\`([^\`]+)\`/g, (_, code) => {
        const idx = codeSpans.length;
        codeSpans.push("<code>" + code + "</code>");
        return "\\x00CODE" + idx + "\\x00";
      });
      // 兼容模型在中文标点后多打空格的加粗写法，例如 **例句： **
      s = s.replace(/\\*\\*([^*]+?)\\*\\*/g, (_, inner) => "<strong>" + inner.trim() + "</strong>");
      s = s.replace(/(^|[^\\*])\\*([^\\*\\n]+?)\\*(?!\\*)/g, "$1<em>$2</em>");
      s = s.replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
      s = s.replace(/\\x00CODE(\\d+)\\x00/g, (_, idx) => codeSpans[Number(idx)] || "");
      return s;
    }

    function renderMarkdown(md) {
      const lines = String(md ?? "").replace(/\\r\\n/g, "\\n").split("\\n");
      const out = [];
      let i = 0;
      let listType = null;
      let paraLines = [];

      const flushPara = () => {
        if (!paraLines.length) return;
        const rawText = paraLines.join("\\n");
        const en = extractSpeakableEnglish(stripMarkdown(rawText));
        const speakHtml = en ? '<button type="button" class="speak speak--inline" data-speak="' + esc(en) + '" title="朗读例句">' + ICONS.speaker + '</button>' : "";
        out.push("<p>" + paraLines.map(renderInlineMd).join("<br/>") + speakHtml + "</p>");
        paraLines = [];
      };
      const closeList = () => {
        if (!listType) return;
        out.push(listType === "ul" ? "</ul>" : "</ol>");
        listType = null;
      };

      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (trimmed.startsWith("\`\`\`")) {
          flushPara();
          closeList();
          const codeLines = [];
          i++;
          while (i < lines.length && !lines[i].trim().startsWith("\`\`\`")) {
            codeLines.push(lines[i]);
            i++;
          }
          i++;
          out.push("<pre><code>" + esc(codeLines.join("\\n")) + "</code></pre>");
          continue;
        }

        if (!trimmed) {
          flushPara();
          closeList();
          i++;
          continue;
        }

        if (/^(-{3,}|\\*{3,}|_{3,})$/.test(trimmed)) {
          flushPara();
          closeList();
          out.push("<hr/>");
          i++;
          continue;
        }

        const headMatch = trimmed.match(/^(#{1,4})\\s+(.+)$/);
        if (headMatch) {
          flushPara();
          closeList();
          const lvl = headMatch[1].length;
          out.push("<h" + lvl + ">" + renderInlineMd(headMatch[2]) + "</h" + lvl + ">");
          i++;
          continue;
        }

        const quoteMatch = line.match(/^\\s*>\\s?(.*)$/);
        if (quoteMatch) {
          flushPara();
          closeList();
          const qLines = [quoteMatch[1]];
          i++;
          while (i < lines.length && /^\\s*>\\s?/.test(lines[i])) {
            qLines.push(lines[i].replace(/^\\s*>\\s?/, ""));
            i++;
          }
          out.push("<blockquote>" + qLines.map(renderInlineMd).join("<br/>") + "</blockquote>");
          continue;
        }

        const ulMatch = line.match(/^\\s*[-*•]\\s+(.+)$/);
        if (ulMatch) {
          flushPara();
          if (listType !== "ul") {
            closeList();
            out.push("<ul>");
            listType = "ul";
          }
          const en = extractSpeakableEnglish(stripMarkdown(ulMatch[1]));
          const speakHtml = en ? '<button type="button" class="speak speak--inline" data-speak="' + esc(en) + '" title="朗读例句">' + ICONS.speaker + '</button>' : "";
          out.push("<li>" + renderInlineMd(ulMatch[1]) + speakHtml + "</li>");
          i++;
          continue;
        }

        const olMatch = line.match(/^\\s*\\d+[.)]\\s+(.+)$/);
        if (olMatch) {
          flushPara();
          if (listType !== "ol") {
            closeList();
            out.push("<ol>");
            listType = "ol";
          }
          const en = extractSpeakableEnglish(stripMarkdown(olMatch[1]));
          const speakHtml = en ? '<button type="button" class="speak speak--inline" data-speak="' + esc(en) + '" title="朗读例句">' + ICONS.speaker + '</button>' : "";
          out.push("<li>" + renderInlineMd(olMatch[1]) + speakHtml + "</li>");
          i++;
          continue;
        }

        closeList();
        paraLines.push(line);
        i++;
      }

      flushPara();
      closeList();
      return out.join("");
    }

    function parseExp(raw) {
      if (!raw) return null;
      let s = String(raw).trim();
      if (s.startsWith("\`\`\`")) {
        s = s.replace(/^\`\`\`[a-zA-Z]*\\s*/, "").replace(/\`\`\`\\s*$/, "").trim();
      }
      try { return JSON.parse(s); } catch { return null; }
    }

    function detectMode(exp) {
      if (!exp) return null;
      if (exp.mode === "word" || exp.mode === "sentence" || exp.mode === "translate") return exp.mode;
      if ((exp.english && String(exp.english).trim()) || (Array.isArray(exp.wordChoice) && exp.wordChoice.length) || (Array.isArray(exp.alternatives) && exp.alternatives.length)) return "translate";
      if ((exp.translation && String(exp.translation).trim()) || (exp.structure && String(exp.structure).trim()) || (Array.isArray(exp.keyPoints) && exp.keyPoints.length)) return "sentence";
      return "word";
    }

    function extractSense(raw) {
      const exp = parseExp(raw);
      if (!exp) return "";
      return String(exp.senseHere || exp.translation || exp.english || "").trim();
    }

    function formatRelative(ts) {
      const diff = Date.now() - ts;
      const min = Math.floor(diff / 60000);
      if (min < 1) return "刚刚";
      if (min < 60) return min + " 分钟前";
      const hr = Math.floor(min / 60);
      if (hr < 24) return hr + " 小时前";
      const day = Math.floor(hr / 24);
      if (day < 7) return day + " 天前";
      const d = new Date(ts);
      return (d.getMonth() + 1) + "/" + d.getDate();
    }

    function groupLabel(ts) {
      const now = new Date();
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const dayMs = 86400000;
      if (ts >= startToday) return "今天";
      if (ts >= startToday - dayMs) return "昨天";
      if (ts >= startToday - 6 * dayMs) return "本周";
      const d = new Date(ts);
      return d.getFullYear() === now.getFullYear()
        ? (d.getMonth() + 1) + " 月"
        : d.getFullYear() + " 年 " + (d.getMonth() + 1) + " 月";
    }

    function highlightContext(context, target) {
      if (!context) return "";
      const c = String(context);
      const t = String(target || "").trim();
      if (!t) return esc(c);
      const idx = c.toLowerCase().indexOf(t.toLowerCase());
      if (idx === -1) return esc(c);
      return esc(c.slice(0, idx)) + '<mark class="result__context-mark">' + esc(c.slice(idx, idx + t.length)) + "</mark>" + esc(c.slice(idx + t.length));
    }

    function stripMarkdown(md) {
      return String(md ?? "")
        .replace(/\\r\\n/g, "\\n")
        .replace(/\`\`\`[a-zA-Z0-9_-]*\\n?([\\s\\S]*?)\`\`\`/g, "$1")
        .replace(/\\[([^\\]]+)\\]\\([^)]+\\)/g, "$1")
        .replace(/\`([^\`]+)\`/g, "$1")
        .replace(/\\*\\*([^*]+)\\*\\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/\\*([^\\*\\n]+)\\*/g, "$1")
        .replace(/~~([^~]+)~~/g, "$1")
        .replace(/^\\s{0,3}#{1,6}\\s+/gm, "")
        .replace(/^\\s*>\\s?/gm, "")
        .replace(/^\\s*[-*•]\\s+/gm, "")
        .replace(/^\\s*\\d+[.)]\\s+/gm, "")
        .replace(/\\n{3,}/g, "\\n\\n")
        .trim();
    }

    function extractSpeakableEnglish(raw) {
      const text = String(raw ?? "").trim();
      if (!text) return null;
      const lines = text.split(/\\n+/).map((l) => l.trim()).filter(Boolean);
      let candidate = lines[0] || "";
      if (lines.length > 1 && !/[\\u4e00-\\u9fff]/.test(candidate)) {
        const enLines = [];
        for (const l of lines) {
          if (/[\\u4e00-\\u9fff]/.test(l)) break;
          enLines.push(l);
        }
        candidate = enLines.join(" ");
      } else {
        candidate = text;
      }
      candidate = candidate
        .replace(/\\s*[（(][^()（）]*[\\u4e00-\\u9fff][^()（）]*[）)]\\s*$/, "")
        .replace(/\\s*[—–\\-|｜/／]\\s*[^\\n]*[\\u4e00-\\u9fff][^\\n]*$/, "")
        .replace(/^["“'‘]+|["”'’]+$/g, "")
        .trim();
      if (!candidate || /[\\u4e00-\\u9fff]/.test(candidate)) return null;
      const words = candidate.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || [];
      if (words.length < 3 || candidate.length < 12) return null;
      return candidate;
    }

    function isDictEligible(text) {
      const t = String(text ?? "").trim();
      if (!t || t.length > 40) return false;
      const words = t.split(/\\s+/).filter(Boolean);
      return words.length >= 1 && words.length <= 3 && /[A-Za-z]/.test(t) && /^[A-Za-z\\s'\\u2019-]+$/.test(t);
    }

    const audioCache = new Map();
    let activeAudio = null;
    let activeSpeakBtn = null;

    function stopAudio() {
      if (activeAudio) {
        activeAudio.pause();
        activeAudio = null;
      }
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (activeSpeakBtn) {
        activeSpeakBtn.classList.remove("speak--on");
        activeSpeakBtn = null;
      }
    }

    function speakWithBrowser(text, btn) {
      if (!("speechSynthesis" in window)) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      if (btn) {
        activeSpeakBtn = btn;
        btn.classList.add("speak--on");
      }
      u.onend = u.onerror = () => {
        if (activeSpeakBtn === btn) {
          btn.classList.remove("speak--on");
          activeSpeakBtn = null;
        }
      };
      window.speechSynthesis.speak(u);
    }

    async function speakText(text, btn) {
      if (!text) return;
      if (btn && activeSpeakBtn === btn) {
        stopAudio();
        return;
      }
      stopAudio();

      if (isDictEligible(text)) {
        const key = text.trim().toLowerCase().replace(/\\s+/g, " ");
        try {
          let url = audioCache.get(key);
          if (!url) {
            const res = await fetch("/api/tts?text=" + encodeURIComponent(key) + "&accent=us", {
              headers: { Authorization: "Bearer " + token },
            });
            if (!res.ok) throw new Error("tts unavailable");
            const blob = await res.blob();
            url = URL.createObjectURL(blob);
            audioCache.set(key, url);
          }
          const audio = new Audio(url);
          activeAudio = audio;
          if (btn) {
            activeSpeakBtn = btn;
            btn.classList.add("speak--on");
          }
          audio.onended = audio.onerror = () => {
            if (activeAudio === audio) activeAudio = null;
            if (activeSpeakBtn === btn) {
              btn.classList.remove("speak--on");
              activeSpeakBtn = null;
            }
          };
          await audio.play();
          return;
        } catch {
          stopAudio();
        }
      }
      speakWithBrowser(text, btn);
    }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        ...opts,
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          ...(opts.headers || {}),
        },
      });
      if (res.status === 401) {
        logout("Token 无效，请重新登录");
        throw new Error("Unauthorized");
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }

    function showLogin(msg = "") {
      $("loginView").classList.remove("hidden");
      $("appView").classList.add("hidden");
      $("loginErr").textContent = msg;
      $("tokenInput").focus();
    }

    function showApp() {
      $("loginView").classList.add("hidden");
      $("appView").classList.remove("hidden");
    }

    function logout(msg = "") {
      localStorage.removeItem(TOKEN_KEY);
      token = "";
      items = [];
      selectedId = null;
      currentDetail = null;
      showLogin(msg);
    }

    function renderSidebar() {
      const list = $("sidebarList");
      if (!items.length) {
        const q = $("searchInput").value.trim();
        list.innerHTML = '<div class="sidebar__empty">' + (q ? "没有匹配的记录" : starredOnly ? "还没有收藏生词" : "还没有查询记录<br/>在桌面端 Glossa 点击「立即同步」即可同步") + "</div>";
        return;
      }

      const groups = [];
      const map = new Map();
      for (const item of items) {
        const g = groupLabel(item.createdAt);
        if (!map.has(g)) {
          const arr = [];
          map.set(g, arr);
          groups.push([g, arr]);
        }
        map.get(g).push(item);
      }

      list.innerHTML = groups.map(([label, arr]) => {
        const rows = arr.map((it) => {
          const active = it.id === selectedId ? " entry--active" : "";
          const sense = extractSense(it.explanation);
          return '<li class="entry' + active + '">' +
            '<button type="button" class="entry__main" data-id="' + esc(it.id) + '">' +
              '<span class="entry__head">' +
                '<span class="entry__word">' + esc(it.text) + '</span>' +
                (it.eudicSynced ? ICONS.book : "") +
                (it.starred ? '<svg class="entry__star" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>' : "") +
              '</span>' +
              '<span class="entry__row">' +
                '<span class="entry__sense">' + esc(sense) + '</span>' +
                '<span class="entry__meta">' + esc(formatRelative(it.createdAt)) + '</span>' +
              '</span>' +
            '</button>' +
          '</li>';
        }).join("");
        return '<h3 class="sidebar__group">' + esc(label) + '</h3><ul class="sidebar__items">' + rows + '</ul>';
      }).join("");

      list.querySelectorAll(".entry__main").forEach((btn) => {
        btn.onclick = () => selectEntry(btn.dataset.id, true);
      });
    }

    function renderPanel(tone, icon, title, bodyHtml) {
      return '<section class="panel panel--' + tone + '"><h2 class="panel__head">' + icon + esc(title) + '</h2>' + bodyHtml + '</section>';
    }

    function renderCard(exp, raw) {
      if (!exp) return '<pre class="card card--raw">' + esc(raw || "") + '</pre>';
      const mode = detectMode(exp) || "word";
      let html = "";

      const grammarIssue = exp.grammar && typeof exp.grammar.issue === "string" ? exp.grammar.issue.trim() : "";
      const grammarFix = exp.grammar && typeof exp.grammar.corrected === "string" ? exp.grammar.corrected.trim() : "";
      if (mode !== "translate" && grammarIssue) {
        html += renderPanel(
          "danger",
          ICONS.fix,
          "句子修正",
          '<p class="card__grammar-issue">' + esc(grammarIssue) + '</p>' +
          (grammarFix ? '<p class="card__grammar-fix">' + esc(grammarFix) + '</p>' : "")
        );
      }

      if (mode === "translate") {
        const english = typeof exp.english === "string" ? exp.english.trim() : "";
        if (english) {
          html += renderPanel(
            "ok",
            ICONS.translate,
            "英文表达",
            '<p class="card__english">' + esc(english) +
              '<button type="button" class="speak speak--inline" data-speak="' + esc(english) + '" title="朗读英文表达">' + ICONS.speaker + '</button>' +
              '<button type="button" class="speak speak--inline" data-copy="' + esc(english) + '" title="复制英文表达">' + ICONS.copy + '</button>' +
            '</p>'
          );
        }
        const choices = Array.isArray(exp.wordChoice) ? exp.wordChoice : [];
        if (choices.length) {
          html += renderPanel(
            "accent",
            ICONS.key,
            "选词解析",
            '<div class="keygrid">' + choices.map((c) =>
              '<div class="keycard"><p class="keycard__term">' + esc(c.term) + '</p><p class="keycard__note">' + esc(c.note) + '</p></div>'
            ).join("") + '</div>'
          );
        }
        const alts = Array.isArray(exp.alternatives) ? exp.alternatives : [];
        if (alts.length) {
          html += renderPanel(
            "plain",
            ICONS.swap,
            "其他说法",
            '<ul class="card__alternatives">' + alts.map((a) =>
              '<li><p class="card__alt-text">' + esc(a.text) +
                (a.text ? '<button type="button" class="speak speak--inline" data-copy="' + esc(a.text) + '" title="复制该说法">' + ICONS.copy + '</button>' : "") +
              '</p>' + (a.when ? '<p class="card__alt-when">' + esc(a.when) + '</p>' : "") + '</li>'
            ).join("") + '</ul>'
          );
        }
      } else if (mode === "sentence") {
        const trans = typeof exp.translation === "string" ? exp.translation.trim() : "";
        if (trans) {
          const title = /[\u4e00-\u9fff]/.test(trans) ? "中文翻译" : "句意改写";
          html += renderPanel("ok", ICONS.translate, title, '<p class="card__sense">' + esc(trans) + '</p>');
        }
        const structure = typeof exp.structure === "string" ? exp.structure.trim() : "";
        const points = Array.isArray(exp.keyPoints) ? exp.keyPoints : [];
        if (structure || points.length) {
          let body = structure ? '<p class="card__grammar-issue">' + esc(structure) + '</p>' : "";
          if (points.length) {
            body += '<ul class="rows">' + points.map((p) =>
              '<li><span class="rows__term">' + esc(p.term) + '</span><span class="rows__note">' + esc(p.note) + '</span></li>'
            ).join("") + '</ul>';
          }
          html += renderPanel("accent", ICONS.structure, "语法解析", body);
        }
      } else {
        const phonetic = typeof exp.phonetic === "string" ? exp.phonetic.trim().replace(/^\\/+|\\/+$/g, "") : "";
        const pos = typeof exp.pos === "string" ? exp.pos.trim() : "";
        if (phonetic || pos) {
          html += '<p class="card__meta">' +
            (phonetic ? '<span>/' + esc(phonetic) + '/</span>' : "") +
            (pos ? '<span class="card__pos">' + esc(pos) + '</span>' : "") +
          '</p>';
        }
        const sense = typeof exp.senseHere === "string" ? exp.senseHere.trim() : "";
        const why = typeof exp.why === "string" ? exp.why.trim() : "";
        const cols = Array.isArray(exp.collocations) ? exp.collocations.filter((x) => typeof x === "string") : [];
        if (sense || why || cols.length) {
          let body = (sense ? '<p class="card__sense">' + esc(sense) + '</p>' : "") +
            (why ? '<p class="card__why">' + esc(why) + '</p>' : "");
          if (cols.length) {
            body += '<ul class="card__collocations">' + cols.map((c) => '<li>' + esc(c) + '</li>').join("") + '</ul>';
          }
          html += renderPanel("ok", ICONS.translate, "这里的意思", body);
        }
        const exEn = exp.example && typeof exp.example.en === "string" ? exp.example.en.trim() : "";
        const exZh = exp.example && typeof exp.example.zh === "string" ? exp.example.zh.trim() : "";
        if (exEn) {
          html += renderPanel(
            "accent",
            ICONS.quote,
            "例句",
            '<p class="card__example-en">' + esc(exEn) +
              '<button type="button" class="speak speak--inline" data-speak="' + esc(exEn) + '" title="朗读例句">' + ICONS.speaker + '</button>' +
            '</p>' +
            (exZh ? '<p class="card__example-zh">' + esc(exZh) + '</p>' : "")
          );
        }
      }

      return '<div class="card">' + (html || '<pre class="card--raw">' + esc(raw || "") + '</pre>') + '</div>';
    }

    function renderDetail(detail) {
      const pane = $("detailPane");
      if (!detail) {
        pane.innerHTML = '<p class="lookup__empty">在左侧选择一条查询记录查看详情。</p>';
        return;
      }

      const exp = parseExp(detail.explanation);
      const mode = detectMode(exp);
      const modeLabel = mode === "translate" ? "译成英文" : mode === "sentence" ? "英文句子释义" : mode === "word" ? "单词 / 短语释义" : "";
      const canSpeakTitle = mode !== "translate";

      let html = '<div class="result__head">' +
        '<h1 class="result__title">' + esc(detail.text) + '</h1>' +
        '<div class="result__actions">' +
          (canSpeakTitle ? '<button type="button" class="speak" data-speak="' + esc(detail.text) + '" title="朗读原文">' + ICONS.speaker + '</button>' : "") +
          '<button type="button" id="starBtn" class="speak' + (detail.starred ? " speak--star" : "") + '" title="' + (detail.starred ? "移出生词本" : "加入生词本") + '">' +
            (detail.starred ? ICONS.starFilled : ICONS.starOutline) +
          '</button>' +
          (detail.lookupCount > 1 ? '<span class="badge badge--count" title="共查询过 ' + detail.lookupCount + ' 次">第 ' + detail.lookupCount + ' 次</span>' : "") +
          (modeLabel ? '<span class="badge">' + esc(modeLabel) + '</span>' : "") +
        '</div>' +
      '</div>';

      if (detail.context && String(detail.context).trim()) {
        html += '<p class="result__context">' + highlightContext(detail.context, detail.text) + '</p>';
      }

      html += renderCard(exp, detail.explanation);

      if (detail.turns && detail.turns.length) {
        html += '<div class="turns-divider"></div>';
        html += detail.turns.map((t) => {
          if (t.role === "user") {
            return '<div class="turn turn--user">' + esc(t.content) + '</div>';
          }
          const plain = stripMarkdown(t.content);
          return '<div class="turn turn--assistant">' +
            renderMarkdown(t.content) +
            (plain
              ? '<div class="turn__actions">' +
                  '<button type="button" class="speak" data-speak="' + esc(plain) + '" title="朗读整条回复">' + ICONS.speaker + '</button>' +
                  '<button type="button" class="speak" data-copy="' + esc(t.content) + '" title="复制回复">' + ICONS.copy + '</button>' +
                '</div>'
              : "") +
          '</div>';
        }).join("");
      }

      pane.innerHTML = html;
      pane.scrollTop = 0;

      pane.querySelectorAll("[data-speak]").forEach((btn) => {
        btn.onclick = () => speakText(btn.dataset.speak, btn);
      });
      pane.querySelectorAll("[data-copy]").forEach((btn) => {
        btn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(btn.dataset.copy);
            btn.classList.add("speak--on");
            setTimeout(() => btn.classList.remove("speak--on"), 1200);
          } catch {}
        };
      });

      const starBtn = $("starBtn");
      if (starBtn) {
        starBtn.onclick = async () => {
          const next = !detail.starred;
          try {
            await api("/api/star", { method: "POST", body: JSON.stringify({ text: detail.text, starred: next }) });
            detail.starred = next;
            const norm = detail.text.trim().toLowerCase();
            items.forEach((it) => {
              if (it.text.trim().toLowerCase() === norm) it.starred = next;
            });
            if (starredOnly && !next) {
              items = items.filter((it) => it.text.trim().toLowerCase() !== norm);
            }
            renderSidebar();
            renderDetail(detail);
            refreshStats();
          } catch {}
        };
      }
    }

    async function selectEntry(id, openMobileDetail) {
      selectedId = id;
      renderSidebar();
      const matched = items.find((i) => i.id === id);
      $("mobileTitle").textContent = matched ? matched.text : "";
      if (openMobileDetail) {
        if (!$("appView").classList.contains("is-detail")) {
          window.history.pushState({ detail: id }, "");
        }
        $("appView").classList.add("is-detail");
      }
      $("detailPane").innerHTML = '<p class="lookup__empty">加载中…</p>';
      try {
        const data = await api("/api/history/" + encodeURIComponent(id));
        if (selectedId !== id) return;
        currentDetail = data.detail;
        if (currentDetail) $("mobileTitle").textContent = currentDetail.text;
        renderDetail(currentDetail);
      } catch {
        if (selectedId === id) {
          $("detailPane").innerHTML = '<p class="lookup__empty">加载失败，请重试。</p>';
        }
      }
    }

    async function refreshStats() {
      try {
        const p = await api("/api/ping");
        $("brandStats").textContent = p.lookups + " 条记录 · " + p.vocab + " 个生词";
      } catch {}
    }

    async function loadList(autoSelect = false) {
      const q = $("searchInput").value.trim();
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (starredOnly) params.set("starred", "1");
      try {
        const data = await api("/api/history?" + params.toString());
        items = data.items || [];
        renderSidebar();
        if (autoSelect && items.length && window.innerWidth > 720) {
          const keep = items.find((i) => i.id === selectedId);
          selectEntry(keep ? keep.id : items[0].id, false);
        } else if (!items.length && !currentDetail) {
          renderDetail(null);
        }
      } catch {}
    }

    async function tryConnect(t) {
      token = t.trim();
      if (!token) return;
      try {
        const p = await api("/api/ping");
        localStorage.setItem(TOKEN_KEY, token);
        showApp();
        $("brandStats").textContent = p.lookups + " 条记录 · " + p.vocab + " 个生词";
        loadList(true);
      } catch {
        $("loginErr").textContent = "连接失败，请检查 Sync Token 是否正确。";
      }
    }

    $("loginBtn").onclick = () => tryConnect($("tokenInput").value);
    $("tokenInput").onkeydown = (e) => { if (e.key === "Enter") tryConnect($("tokenInput").value); };
    $("logoutBtn").onclick = () => logout();
    $("refreshBtn").onclick = async () => {
      const btn = $("refreshBtn");
      if (btn.disabled) return;
      btn.disabled = true;
      btn.classList.add("is-spinning");
      try {
        const tasks = [refreshStats(), loadList(false)];
        if (selectedId) {
          tasks.push(
            api("/api/history/" + encodeURIComponent(selectedId)).then((data) => {
              if (data.detail) {
                currentDetail = data.detail;
                renderDetail(currentDetail);
              }
            }).catch(() => {}),
          );
        }
        await Promise.all(tasks);
      } finally {
        btn.classList.remove("is-spinning");
        btn.disabled = false;
      }
    };
    $("backBtn").onclick = () => {
      if (window.history.state && window.history.state.detail) {
        window.history.back();
      } else {
        $("appView").classList.remove("is-detail");
      }
    };
    window.addEventListener("popstate", () => {
      $("appView").classList.remove("is-detail");
    });

    $("tabAll").onclick = () => {
      starredOnly = false;
      $("tabAll").classList.add("is-active");
      $("tabVocab").classList.remove("is-active");
      loadList(true);
    };
    $("tabVocab").onclick = () => {
      starredOnly = true;
      $("tabVocab").classList.add("is-active");
      $("tabAll").classList.remove("is-active");
      loadList(true);
    };

    $("searchInput").oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadList(false), 200);
    };

    const urlParams = new URLSearchParams(window.location.search);
    const queryToken = (urlParams.get("token") || "").trim();
    if (queryToken) {
      token = queryToken;
      urlParams.delete("token");
      const nextQuery = urlParams.toString();
      const nextUrl = window.location.pathname + (nextQuery ? "?" + nextQuery : "") + window.location.hash;
      window.history.replaceState(null, "", nextUrl);
    }

    if (token) {
      tryConnect(token);
    } else {
      showLogin();
    }
  </script>
</body>
</html>`;

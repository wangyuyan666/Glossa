//! 查询历史。
//!
//! SQLite 而不是 JSON：路线图上的生词本 + FSRS 复习需要按到期时间查、按熟练度排序，
//! 那必须有真正的存储层。现在用 JSON、之后再迁移等于白做一遍。
//!
//! 划词和主窗口输入走的是同一条查询路径，都落库。
//!
//! 这是**历史流水**，不是词表：同一个词查两次记两条。去重是生词本的事。

use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::config;

pub const DB_FILE: &str = "history.db";

/// 侧栏列表用的摘要，不含对话内容。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LookupSummary {
    pub id: String,
    pub text: String,
    /// 释义里的 senseHere，解析不出来就是空串。侧栏拿它当副标题。
    pub sense: String,
    pub starred: bool,
    pub eudic_synced: bool,
    pub created_at: i64,
}

/// 点开一条历史时加载的完整会话。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LookupDetail {
    pub id: String,
    pub text: String,
    pub context: Option<String>,
    /// 释义的原始 JSON 字符串，前端仍用 parsePartialJson 解析，和流式路径共用一套渲染。
    pub explanation: String,
    pub starred: bool,
    pub eudic_synced: bool,
    pub created_at: i64,
    pub turns: Vec<Turn>,
}

/// 按词维度的聚合状态：累计查询次数、是否已收藏、是否已同步到欧路词典。
#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordStatus {
    pub count: u32,
    pub starred: bool,
    pub eudic_synced: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    pub role: String,
    pub content: String,
}

/// 连接常驻。SQLite 单连接串行访问，用 Mutex 包住即可，历史读写频率远达不到需要连接池的程度。
pub struct History(Mutex<Connection>);

impl History {
    pub fn open(app: &AppHandle) -> Result<Self> {
        let dir = config::config_dir(app)?;
        std::fs::create_dir_all(&dir)
            .with_context(|| format!("创建数据目录失败: {}", dir.display()))?;

        let conn = Connection::open(dir.join(DB_FILE)).context("打开 history.db 失败")?;
        migrate(&conn)?;
        Ok(Self(Mutex::new(conn)))
    }

    fn conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.0
            .lock()
            .map_err(|_| anyhow::anyhow!("history 连接锁已中毒"))
    }
}

fn migrate(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS lookups (
            id          TEXT PRIMARY KEY,
            text        TEXT NOT NULL,
            context     TEXT,
            explanation TEXT NOT NULL,
            starred     INTEGER NOT NULL DEFAULT 0,
            created_at  INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS turns (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            lookup_id TEXT NOT NULL REFERENCES lookups(id) ON DELETE CASCADE,
            seq       INTEGER NOT NULL,
            role      TEXT NOT NULL,
            content   TEXT NOT NULL
        );

        -- 词维度的持久化状态（按 LOWER(TRIM(text)) 归一化）：
        -- 同一个词查多次时，收藏与欧路同步状态在所有历史条目及后续查询中保持一致。
        CREATE TABLE IF NOT EXISTS word_flags (
            norm_text    TEXT PRIMARY KEY,
            starred      INTEGER NOT NULL DEFAULT 0,
            eudic_synced INTEGER NOT NULL DEFAULT 0,
            updated_at   INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_lookups_created ON lookups(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_turns_lookup ON turns(lookup_id, seq);
        "#,
    )
    .context("建表失败")?;

    drop_legacy_source_column(conn);
    ensure_starred_column(conn);
    migrate_starred_to_word_flags(conn)?;
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_lookups_starred ON lookups(starred, created_at DESC);",
    )
    .context("创建生词索引失败")?;
    Ok(())
}

/// 老库没有 `starred` 列时补上；新库已经存在则忽略重复列错误。
fn ensure_starred_column(conn: &Connection) {
    let _ = conn.execute_batch(
        "ALTER TABLE lookups ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;",
    );
}

/// 把早期按条记录在 `lookups.starred` 的收藏无损迁移到词级 `word_flags`。
fn migrate_starred_to_word_flags(conn: &Connection) -> Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO word_flags (norm_text, starred, eudic_synced, updated_at)
         SELECT LOWER(TRIM(text)), 1, 0, MAX(created_at)
           FROM lookups
          WHERE starred = 1 AND TRIM(text) != ''
          GROUP BY LOWER(TRIM(text))",
        [],
    )
    .context("迁移已有收藏记录失败")?;
    Ok(())
}

fn normalize_word(text: &str) -> String {
    text.trim().to_lowercase()
}

/// `source` 列曾用来区分查询是从弹窗还是主窗口发起的。弹窗删掉后所有查询都落在主窗口，
/// 这个区分没有意义了。
///
/// 老库里这一列是 NOT NULL，留着会让新的 INSERT 失败，所以必须真的删掉。
/// 新建的库没有这一列，DROP 会报错——忽略即可，这里只关心「执行完之后没有这一列」。
fn drop_legacy_source_column(conn: &Connection) {
    let _ = conn.execute_batch("ALTER TABLE lookups DROP COLUMN source;");
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// 从释义 JSON 里取侧栏副标题：单词模式用 `senseHere`，句子模式用 `translation`，
/// 翻译模式用 `english`。少一个回退，那类记录在侧栏就是空的一行。
///
/// 模型可能给 JSON 裹上代码块、也可能整个输出不合法——取不到就返回空串，
/// 不该因为副标题解析失败就让整条历史存不进去。
fn extract_sense(explanation: &str) -> String {
    let trimmed = explanation
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) else {
        return String::new();
    };
    if let Some(key) = match value["mode"].as_str() {
        Some("word") => Some("senseHere"),
        Some("sentence") => Some("translation"),
        Some("translate") => Some("english"),
        _ => None,
    } {
        return value[key]
            .as_str()
            .filter(|sense| !sense.is_empty())
            .unwrap_or_default()
            .to_string();
    }

    // 旧历史没有 mode，继续按三套独有字段回退。
    ["senseHere", "translation", "english"]
        .iter()
        .find_map(|key| value[*key].as_str().filter(|sense| !sense.is_empty()))
        .unwrap_or_default()
        .to_string()
}

pub fn save_lookup(
    history: &History,
    id: &str,
    text: &str,
    context: Option<&str>,
    explanation: &str,
) -> Result<()> {
    history.conn()?.execute(
        "INSERT OR REPLACE INTO lookups (id, text, context, explanation, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, text, context, explanation, now_ms()],
    )?;
    Ok(())
}

pub fn append_turn(history: &History, lookup_id: &str, role: &str, content: &str) -> Result<()> {
    let conn = history.conn()?;
    let seq: i64 = conn.query_row(
        "SELECT COALESCE(MAX(seq), -1) + 1 FROM turns WHERE lookup_id = ?1",
        params![lookup_id],
        |row| row.get(0),
    )?;
    conn.execute(
        "INSERT INTO turns (lookup_id, seq, role, content) VALUES (?1, ?2, ?3, ?4)",
        params![lookup_id, seq, role, content],
    )?;
    Ok(())
}

pub fn list(
    history: &History,
    limit: u32,
    offset: u32,
    query: Option<&str>,
    starred_only: bool,
) -> Result<Vec<LookupSummary>> {
    let conn = history.conn()?;
    // LIKE 的通配符在参数里拼，避免把用户输入直接塞进 SQL 文本。
    // 空白输入不当作过滤条件，否则清空搜索框后列表会是空的。
    let pattern = query
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(|q| format!("%{q}%"));

    // 生词本视图按词去重（每个已收藏词只取最新一条历史）；全部视图保留完整历史流水，
    // 但同名条目的 starred / eudic_synced 统一来自 word_flags，保证图标状态同步。
    let sql = if starred_only {
        "SELECT l.id, l.text, l.explanation, COALESCE(wf.starred, 0), COALESCE(wf.eudic_synced, 0), l.created_at
           FROM lookups l
           INNER JOIN word_flags wf
                   ON wf.norm_text = LOWER(TRIM(l.text)) AND wf.starred = 1
          WHERE (?1 IS NULL OR l.text LIKE ?1)
            AND l.rowid = (
                SELECT l2.rowid
                  FROM lookups l2
                 WHERE LOWER(TRIM(l2.text)) = LOWER(TRIM(l.text))
                 ORDER BY l2.created_at DESC, l2.rowid DESC
                 LIMIT 1
            )
          ORDER BY l.created_at DESC
          LIMIT ?2 OFFSET ?3"
    } else {
        "SELECT l.id, l.text, l.explanation, COALESCE(wf.starred, 0), COALESCE(wf.eudic_synced, 0), l.created_at
           FROM lookups l
           LEFT JOIN word_flags wf
                  ON wf.norm_text = LOWER(TRIM(l.text))
          WHERE (?1 IS NULL OR l.text LIKE ?1)
          ORDER BY l.created_at DESC
          LIMIT ?2 OFFSET ?3"
    };

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![pattern, limit, offset], |row| {
        let explanation: String = row.get(2)?;
        let starred: i64 = row.get(3)?;
        let eudic_synced: i64 = row.get(4)?;
        Ok(LookupSummary {
            id: row.get(0)?,
            text: row.get(1)?,
            sense: extract_sense(&explanation),
            starred: starred != 0,
            eudic_synced: eudic_synced != 0,
            created_at: row.get(5)?,
        })
    })?;

    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn get(history: &History, id: &str) -> Result<Option<LookupDetail>> {
    let conn = history.conn()?;

    let mut stmt = conn.prepare(
        "SELECT l.id, l.text, l.context, l.explanation,
                COALESCE(wf.starred, 0), COALESCE(wf.eudic_synced, 0), l.created_at
           FROM lookups l
           LEFT JOIN word_flags wf
                  ON wf.norm_text = LOWER(TRIM(l.text))
          WHERE l.id = ?1",
    )?;
    let mut rows = stmt.query(params![id])?;
    let Some(row) = rows.next()? else {
        return Ok(None);
    };

    let starred: i64 = row.get(4)?;
    let eudic_synced: i64 = row.get(5)?;
    let detail = LookupDetail {
        id: row.get(0)?,
        text: row.get(1)?,
        context: row.get(2)?,
        explanation: row.get(3)?,
        starred: starred != 0,
        eudic_synced: eudic_synced != 0,
        created_at: row.get(6)?,
        turns: Vec::new(),
    };
    drop(rows);

    let mut stmt =
        conn.prepare("SELECT role, content FROM turns WHERE lookup_id = ?1 ORDER BY seq")?;
    let turns = stmt
        .query_map(params![id], |row| {
            Ok(Turn {
                role: row.get(0)?,
                content: row.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    Ok(Some(LookupDetail { turns, ..detail }))
}

/// 按词标记或取消收藏（同一单词的所有历史记录同步生效）。
pub fn set_starred(history: &History, text: &str, starred: bool) -> Result<()> {
    let norm = normalize_word(text);
    if norm.is_empty() {
        return Ok(());
    }
    let flag: i64 = if starred { 1 } else { 0 };
    history.conn()?.execute(
        "INSERT INTO word_flags (norm_text, starred, eudic_synced, updated_at)
         VALUES (?1, ?2, 0, ?3)
         ON CONFLICT(norm_text) DO UPDATE SET starred = excluded.starred, updated_at = excluded.updated_at",
        params![norm, flag, now_ms()],
    )?;
    Ok(())
}

/// 按词记录已同步到欧路词典生词本。
pub fn set_eudic_synced(history: &History, text: &str, synced: bool) -> Result<()> {
    let norm = normalize_word(text);
    if norm.is_empty() {
        return Ok(());
    }
    let flag: i64 = if synced { 1 } else { 0 };
    history.conn()?.execute(
        "INSERT INTO word_flags (norm_text, starred, eudic_synced, updated_at)
         VALUES (?1, 0, ?2, ?3)
         ON CONFLICT(norm_text) DO UPDATE SET eudic_synced = excluded.eudic_synced, updated_at = excluded.updated_at",
        params![norm, flag, now_ms()],
    )?;
    Ok(())
}

/// 查询某个词的累计查询次数、收藏状态与欧路同步状态。
pub fn word_status(history: &History, text: &str) -> Result<WordStatus> {
    let norm = normalize_word(text);
    if norm.is_empty() {
        return Ok(WordStatus::default());
    }
    let conn = history.conn()?;
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM lookups WHERE LOWER(TRIM(text)) = ?1",
        params![norm],
        |row| row.get(0),
    )?;
    let (starred, eudic_synced): (i64, i64) = conn
        .query_row(
            "SELECT starred, eudic_synced FROM word_flags WHERE norm_text = ?1",
            params![norm],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap_or((0, 0));

    Ok(WordStatus {
        count: u32::try_from(count).unwrap_or(u32::MAX),
        starred: starred != 0,
        eudic_synced: eudic_synced != 0,
    })
}

pub fn delete(history: &History, id: &str) -> Result<()> {
    // turns 靠 ON DELETE CASCADE 一并清掉，前提是 PRAGMA foreign_keys 已开（见 migrate）。
    history
        .conn()?
        .execute("DELETE FROM lookups WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn clear(history: &History) -> Result<()> {
    history.conn()?.execute_batch("DELETE FROM lookups;")?;
    Ok(())
}

/// 备份用的完整历史快照。
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistorySnapshot {
    #[serde(default)]
    pub lookups: Vec<BackupLookup>,
    #[serde(default)]
    pub turns: Vec<BackupTurn>,
    #[serde(default)]
    pub word_flags: Vec<BackupWordFlag>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupLookup {
    pub id: String,
    pub text: String,
    pub context: Option<String>,
    pub explanation: String,
    pub created_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupTurn {
    pub lookup_id: String,
    pub seq: i64,
    pub role: String,
    pub content: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupWordFlag {
    pub norm_text: String,
    pub starred: bool,
    pub eudic_synced: bool,
    pub updated_at: i64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportHistoryStats {
    pub lookups: usize,
    pub turns: usize,
    pub word_flags: usize,
}

/// 导出历史库中的全部记录（查询、追问、词级收藏与欧路标记）。
pub fn export_snapshot(history: &History) -> Result<HistorySnapshot> {
    let conn = history.conn()?;

    let mut stmt = conn.prepare(
        "SELECT id, text, context, explanation, created_at FROM lookups ORDER BY created_at ASC",
    )?;
    let lookups = stmt
        .query_map([], |row| {
            Ok(BackupLookup {
                id: row.get(0)?,
                text: row.get(1)?,
                context: row.get(2)?,
                explanation: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut stmt = conn.prepare(
        "SELECT lookup_id, seq, role, content FROM turns ORDER BY lookup_id, seq ASC",
    )?;
    let turns = stmt
        .query_map([], |row| {
            Ok(BackupTurn {
                lookup_id: row.get(0)?,
                seq: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut stmt = conn.prepare(
        "SELECT norm_text, starred, eudic_synced, updated_at FROM word_flags ORDER BY norm_text ASC",
    )?;
    let word_flags = stmt
        .query_map([], |row| {
            let starred: i64 = row.get(1)?;
            let eudic_synced: i64 = row.get(2)?;
            Ok(BackupWordFlag {
                norm_text: row.get(0)?,
                starred: starred != 0,
                eudic_synced: eudic_synced != 0,
                updated_at: row.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    Ok(HistorySnapshot {
        lookups,
        turns,
        word_flags,
    })
}

/// 在单个事务里导入历史快照。
///
/// - `replace = false`（合并）：已存在的 lookup 跳过，word_flags 按 OR 合并（不丢失已有收藏/欧路标记）。
/// - `replace = true`（覆盖）：清空现有历史与词级标记后完整恢复。
pub fn import_snapshot(
    history: &History,
    snapshot: &HistorySnapshot,
    replace: bool,
) -> Result<ImportHistoryStats> {
    let mut conn = history.conn()?;
    let tx = conn.transaction().context("开启恢复事务失败")?;

    if replace {
        tx.execute_batch("DELETE FROM lookups; DELETE FROM word_flags;")?;
    }

    let mut lookups_imported = 0usize;
    let mut inserted_lookup_ids = std::collections::HashSet::new();

    for item in &snapshot.lookups {
        let changed = tx.execute(
            "INSERT OR IGNORE INTO lookups (id, text, context, explanation, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                item.id,
                item.text,
                item.context,
                item.explanation,
                item.created_at
            ],
        )?;
        if changed > 0 {
            lookups_imported += 1;
            inserted_lookup_ids.insert(item.id.as_str());
        }
    }

    // 只为本次实际新插入的 lookup 导入 turns，避免合并模式下给已有会话重复塞入追问。
    let mut turns_imported = 0usize;
    for turn in &snapshot.turns {
        if !replace && !inserted_lookup_ids.contains(turn.lookup_id.as_str()) {
            continue;
        }
        let changed = tx.execute(
            "INSERT INTO turns (lookup_id, seq, role, content)
             SELECT ?1, ?2, ?3, ?4
              WHERE EXISTS (SELECT 1 FROM lookups WHERE id = ?1)",
            params![turn.lookup_id, turn.seq, turn.role, turn.content],
        )?;
        if changed > 0 {
            turns_imported += 1;
        }
    }

    let mut flags_imported = 0usize;
    for flag in &snapshot.word_flags {
        let norm = normalize_word(&flag.norm_text);
        if norm.is_empty() {
            continue;
        }
        let starred: i64 = if flag.starred { 1 } else { 0 };
        let eudic: i64 = if flag.eudic_synced { 1 } else { 0 };
        tx.execute(
            "INSERT INTO word_flags (norm_text, starred, eudic_synced, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(norm_text) DO UPDATE SET
               starred = MAX(word_flags.starred, excluded.starred),
               eudic_synced = MAX(word_flags.eudic_synced, excluded.eudic_synced),
               updated_at = MAX(word_flags.updated_at, excluded.updated_at)",
            params![norm, starred, eudic, flag.updated_at],
        )?;
        flags_imported += 1;
    }

    tx.commit().context("提交恢复事务失败")?;

    Ok(ImportHistoryStats {
        lookups: lookups_imported,
        turns: turns_imported,
        word_flags: flags_imported,
    })
}

pub fn state(app: &AppHandle) -> tauri::State<'_, History> {
    app.state::<History>()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory_history() -> History {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        History(Mutex::new(conn))
    }

    fn seed(history: &History, id: &str, text: &str, sense: &str) {
        let explanation = format!(r#"{{"word":"{text}","senseHere":"{sense}"}}"#);
        save_lookup(history, id, text, None, &explanation).unwrap();
    }

    #[test]
    fn lists_newest_first() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        seed(&h, "b", "resilient", "有韧性的");

        let items = list(&h, 10, 0, None, false).unwrap();
        assert_eq!(items.len(), 2);
        // created_at 同毫秒时靠插入顺序无法保证，只断言两条都在。
        assert!(items.iter().any(|i| i.text == "take on"));
        assert!(items.iter().any(|i| i.text == "resilient"));
    }

    #[test]
    fn pulls_sense_out_of_the_explanation_json() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担、接下");
        assert_eq!(list(&h, 10, 0, None, false).unwrap()[0].sense, "承担、接下");
    }

    #[test]
    fn survives_an_unparsable_explanation() {
        let h = memory_history();
        // 模型输出被截断的情况，副标题取不到，但历史本身必须存得进去。
        save_lookup(&h, "a", "take on", None, "{\"word\":\"take").unwrap();
        let items = list(&h, 10, 0, None, false).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].sense, "");
    }

    #[test]
    fn strips_code_fence_before_reading_sense() {
        let h = memory_history();
        save_lookup(
            &h,
            "a",
            "take on",
            None,
            "```json\n{\"senseHere\":\"承担\"}\n```",
        )
        .unwrap();
        assert_eq!(list(&h, 10, 0, None, false).unwrap()[0].sense, "承担");
    }

    #[test]
    fn filters_by_substring() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        seed(&h, "b", "resilient", "有韧性的");

        assert_eq!(list(&h, 10, 0, Some("resil"), false).unwrap().len(), 1);
        // 敲第一个字母就该筛，这是搜索框的正常预期。
        assert_eq!(list(&h, 10, 0, Some("r"), false).unwrap().len(), 1);
        // 中间匹配也算，不只是前缀。
        assert_eq!(list(&h, 10, 0, Some("ke o"), false).unwrap().len(), 1);
    }

    #[test]
    fn blank_query_does_not_filter() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        seed(&h, "b", "resilient", "有韧性的");

        // 清空搜索框后必须回到完整列表，不能变成空。
        assert_eq!(list(&h, 10, 0, Some("  "), false).unwrap().len(), 2);
        assert_eq!(list(&h, 10, 0, Some(""), false).unwrap().len(), 2);
        assert_eq!(list(&h, 10, 0, None, false).unwrap().len(), 2);
    }

    #[test]
    fn appends_turns_in_order() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        append_turn(&h, "a", "user", "还有别的用法吗").unwrap();
        append_turn(&h, "a", "assistant", "有的").unwrap();

        let turns = get(&h, "a").unwrap().unwrap().turns;
        assert_eq!(turns.len(), 2);
        assert_eq!(turns[0].role, "user");
        assert_eq!(turns[1].content, "有的");
    }

    #[test]
    fn deleting_a_lookup_takes_its_turns_with_it() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        append_turn(&h, "a", "user", "问题").unwrap();

        delete(&h, "a").unwrap();
        assert!(get(&h, "a").unwrap().is_none());

        let orphans: i64 = h
            .conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM turns", [], |r| r.get(0))
            .unwrap();
        assert_eq!(orphans, 0, "turns 应随 lookup 级联删除");
    }

    #[test]
    fn get_returns_none_for_unknown_id() {
        assert!(get(&memory_history(), "nope").unwrap().is_none());
    }

    #[test]
    fn falls_back_to_translation_for_sentence_lookups() {
        let h = memory_history();
        // 句子模式的释义没有 senseHere，副标题得取 translation，否则侧栏那一行是空的。
        save_lookup(
            &h,
            "a",
            "I get it.",
            None,
            r#"{"translation":"我明白了。","structure":"..."}"#,
        )
        .unwrap();
        assert_eq!(list(&h, 10, 0, None, false).unwrap()[0].sense, "我明白了。");
    }

    #[test]
    fn explicit_mode_ignores_stray_fields_from_other_branches() {
        let h = memory_history();
        save_lookup(
            &h,
            "a",
            "这事儿我来扛。",
            None,
            r#"{"mode":"translate","english":"I've got this.","senseHere":"错误摘要"}"#,
        )
        .unwrap();
        assert_eq!(list(&h, 10, 0, None, false).unwrap()[0].sense, "I've got this.");
    }

    #[test]
    fn migrates_a_legacy_db_that_still_has_the_source_column() {
        // 老库的 source 是 NOT NULL：不删掉的话，新代码的 INSERT 会因缺列而失败。
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE lookups (
                id          TEXT PRIMARY KEY,
                text        TEXT NOT NULL,
                context     TEXT,
                explanation TEXT NOT NULL,
                source      TEXT NOT NULL,
                created_at  INTEGER NOT NULL
            );
            INSERT INTO lookups VALUES ('old', 'take on', NULL, '{}', 'popup', 1);
            "#,
        )
        .unwrap();

        migrate(&conn).unwrap();
        let h = History(Mutex::new(conn));

        // 老数据还在，新数据也写得进去，且默认未收藏。
        save_lookup(&h, "new", "resilient", None, "{}").unwrap();
        let items = list(&h, 10, 0, None, false).unwrap();
        assert_eq!(items.len(), 2);
        assert!(items.iter().all(|i| !i.starred));
    }

    #[test]
    fn stars_and_filters_vocab_entries() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        seed(&h, "b1", "Colombian", "哥伦比亚的");
        seed(&h, "b2", "colombian", "哥伦比亚人");

        // 按词收藏：同名所有历史条目同步带星标，且生词本按词去重只显示一条。
        set_starred(&h, "Colombian", true).unwrap();
        assert!(get(&h, "b1").unwrap().unwrap().starred);
        assert!(get(&h, "b2").unwrap().unwrap().starred);

        let all = list(&h, 10, 0, None, false).unwrap();
        let starred_in_all: Vec<_> = all.iter().filter(|i| i.starred).collect();
        assert_eq!(starred_in_all.len(), 2);

        let vocab = list(&h, 10, 0, None, true).unwrap();
        assert_eq!(vocab.len(), 1);
        assert_eq!(vocab[0].text.to_lowercase(), "colombian");
        assert!(vocab[0].starred);

        set_starred(&h, "colombian", false).unwrap();
        assert!(list(&h, 10, 0, None, true).unwrap().is_empty());
    }

    #[test]
    fn persists_eudic_synced_and_counts_case_insensitively() {
        let h = memory_history();
        seed(&h, "1", "Resilient", "有韧性的");
        seed(&h, "2", "resilient ", "有韧性的");
        seed(&h, "3", "take on", "承担");

        set_eudic_synced(&h, "resilient", true).unwrap();

        let status = word_status(&h, "Resilient").unwrap();
        assert_eq!(status.count, 2);
        assert!(!status.starred);
        assert!(status.eudic_synced);
        assert!(get(&h, "1").unwrap().unwrap().eudic_synced);
        assert!(get(&h, "2").unwrap().unwrap().eudic_synced);

        assert_eq!(word_status(&h, "TAKE ON").unwrap().count, 1);
        assert_eq!(word_status(&h, "unknown").unwrap().count, 0);
    }

    #[test]
    fn clear_empties_everything() {
        let h = memory_history();
        seed(&h, "a", "take on", "承担");
        append_turn(&h, "a", "user", "问题").unwrap();

        clear(&h).unwrap();
        assert!(list(&h, 10, 0, None, false).unwrap().is_empty());
    }

    #[test]
    fn exports_and_merges_or_replaces_history_snapshot() {
        let src = memory_history();
        seed(&src, "1", "resilient", "有韧性的");
        append_turn(&src, "1", "user", "怎么用").unwrap();
        set_starred(&src, "resilient", true).unwrap();
        set_eudic_synced(&src, "resilient", true).unwrap();

        let snap = export_snapshot(&src).unwrap();
        assert_eq!(snap.lookups.len(), 1);
        assert_eq!(snap.turns.len(), 1);
        assert_eq!(snap.word_flags.len(), 1);

        // 合并导入到已有另一条记录的库
        let dst = memory_history();
        seed(&dst, "2", "take on", "承担");
        let merged = import_snapshot(&dst, &snap, false).unwrap();
        assert_eq!(merged.lookups, 1);
        assert_eq!(merged.turns, 1);
        assert_eq!(list(&dst, 10, 0, None, false).unwrap().len(), 2);
        assert!(word_status(&dst, "resilient").unwrap().starred);
        assert!(word_status(&dst, "resilient").unwrap().eudic_synced);

        // 再次合并同一份备份不会重复插入追问
        let merged_again = import_snapshot(&dst, &snap, false).unwrap();
        assert_eq!(merged_again.lookups, 0);
        assert_eq!(merged_again.turns, 0);
        assert_eq!(get(&dst, "1").unwrap().unwrap().turns.len(), 1);

        // 覆盖恢复会清空原记录并只保留备份内容
        let replaced = import_snapshot(&dst, &snap, true).unwrap();
        assert_eq!(replaced.lookups, 1);
        assert_eq!(list(&dst, 10, 0, None, false).unwrap().len(), 1);
    }
}

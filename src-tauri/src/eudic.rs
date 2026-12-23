//! 欧路词典开放 API 集成：获取生词本列表、添加单词到指定生词本。
//!
//! 参照 `yuhaowin/wordbook-bob-plugin` 的接口规范：
//! - 获取生词本：`GET  https://api.frdic.com/api/open/v1/studylist/category?language=en`
//! - 添加单词：  `POST https://api.frdic.com/api/open/v1/studylist/words`

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;

const EUDIC_BOOK_LIST_URL: &str =
    "https://api.frdic.com/api/open/v1/studylist/category?language=en";
const EUDIC_ADD_WORD_URL: &str = "https://api.frdic.com/api/open/v1/studylist/words";
const USER_AGENT: &str = "Glossa/1.0";

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EudicWordbook {
    pub id: String,
    pub name: String,
    pub language: String,
}

#[derive(Deserialize)]
struct WordbookListResponse {
    #[serde(default)]
    data: Vec<RawWordbook>,
}

#[derive(Deserialize)]
struct RawWordbook {
    /// 欧路接口里默认生词本的 id 可能是字符串 `"0"`，也容忍数字形式。
    id: serde_json::Value,
    #[serde(default)]
    name: String,
    #[serde(default)]
    language: String,
}

fn value_to_id(v: serde_json::Value) -> Option<String> {
    match v {
        serde_json::Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        serde_json::Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn parse_wordbooks(body: &str) -> Result<Vec<EudicWordbook>> {
    let parsed: WordbookListResponse =
        serde_json::from_str(body).context("解析欧路词典生词本列表失败")?;
    Ok(parsed
        .data
        .into_iter()
        .filter_map(|item| {
            let id = value_to_id(item.id)?;
            Some(EudicWordbook {
                id,
                name: item.name,
                language: item.language,
            })
        })
        .collect())
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .context("初始化 HTTP 客户端失败")
}

/// 获取欧路词典账号下的英语生词本列表。
pub async fn list_wordbooks(token: &str) -> Result<Vec<EudicWordbook>> {
    let token = token.trim();
    if token.is_empty() {
        bail!("请先填写欧路词典授权 Token");
    }

    let resp = client()?
        .get(EUDIC_BOOK_LIST_URL)
        .header("Authorization", token)
        .header("Content-Type", "application/json")
        .send()
        .await
        .context("请求欧路词典失败，请检查网络连接")?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();

    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        bail!("欧路词典 Token 无效或已过期，请重新获取并填写");
    }
    if !status.is_success() {
        bail!("获取欧路词典生词本失败（HTTP {}）：{}", status.as_u16(), body.trim());
    }

    parse_wordbooks(&body)
}

/// 将单个单词或短语添加到指定的欧路词典生词本。
pub async fn add_word(token: &str, wordbook_id: &str, word: &str) -> Result<()> {
    let token = token.trim();
    if token.is_empty() {
        bail!("尚未配置欧路词典授权 Token，请先到设置中配置");
    }
    let wordbook_id = wordbook_id.trim();
    if wordbook_id.is_empty() {
        bail!("尚未选择欧路词典生词本，请先到设置中选择");
    }
    let word = word.trim();
    if word.is_empty() {
        bail!("要添加的内容为空");
    }

    let payload = json!({
        "id": wordbook_id,
        "language": "en",
        "words": [word],
    });

    let resp = client()?
        .post(EUDIC_ADD_WORD_URL)
        .header("Authorization", token)
        .header("Content-Type", "application/json")
        .json(&payload)
        .send()
        .await
        .context("请求欧路词典失败，请检查网络连接")?;

    let status = resp.status();
    if status == reqwest::StatusCode::CREATED || status.is_success() {
        return Ok(());
    }

    let body = resp.text().await.unwrap_or_default();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        bail!("欧路词典 Token 无效或已过期，请在设置中更新");
    }
    bail!(
        "添加到欧路词典失败（HTTP {}）：{}",
        status.as_u16(),
        body.trim()
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_wordbook_list_with_string_and_numeric_ids() {
        let raw = r#"{
            "data": [
                {"id": "0", "language": "en", "name": "我的生词本"},
                {"id": 12345, "language": "en", "name": "技术阅读"}
            ]
        }"#;
        let books = parse_wordbooks(raw).unwrap();
        assert_eq!(books.len(), 2);
        assert_eq!(books[0].id, "0");
        assert_eq!(books[0].name, "我的生词本");
        assert_eq!(books[1].id, "12345");
        assert_eq!(books[1].name, "技术阅读");
    }

    #[test]
    fn skips_entries_with_blank_ids() {
        let raw = r#"{"data":[{"id":"","name":"bad"},{"id":"7","name":"ok"}]}"#;
        let books = parse_wordbooks(raw).unwrap();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].id, "7");
    }
}

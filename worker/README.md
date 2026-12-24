# Glossa Cloud Sync Worker & Mobile PWA

基于 Cloudflare Workers + D1 的轻量云同步与移动端复习 PWA：

- 桌面端 Glossa 通过 `POST /api/sync` 与 D1 双向合并同步历史记录、追问对话和生词本标记。
- 手机浏览器打开部署后的 Worker 地址即可免装 App 使用原句挖空卡片复习、朗读、以及浏览全部历史与生词（支持添加到主屏幕作为 PWA）。

## 部署步骤

在 `worker/` 目录下依次执行：

```bash
cd worker

# 1. 登录 Cloudflare（如果本地 OAuth 凭证已过期）
npx wrangler login

# 2. 创建 D1 数据库，把返回的 database_id 填入 wrangler.toml
npx wrangler d1 create glossa-db

# 3. 初始化表结构
npx wrangler d1 execute glossa-db --remote --file=schema.sql

# 4. 设置访问密钥（自定义一串随机密码，桌面端设置与手机端登录都用同一个）
npx wrangler secret put SYNC_TOKEN

# 5. 部署 Worker
npx wrangler deploy
```

部署完成后：
1. 在 Glossa 桌面端「设置 → 通用与存储 → 云同步（Cloudflare Workers）」填入部署后的 Worker 地址与 `SYNC_TOKEN`，点保存并「立即同步」。
2. 在手机浏览器打开同一个 Worker 地址，输入 `SYNC_TOKEN` 即可开始复习，建议通过浏览器「添加到主屏幕」以 PWA 方式使用。

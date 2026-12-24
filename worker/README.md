# Glossa Cloud Sync Worker & Web Viewer

基于 Cloudflare Workers + D1 的云同步服务端与网页端（PWA）：

- **自动同步**：桌面端 Glossa 新增查询、追问、收藏、欧路同步或删除记录时，自动防抖同步到 D1（也支持在设置页手动「立即同步」）。
- **桌面同款网页端**：浏览器打开 Worker 地址即可按「左侧历史（搜索 / 全部 / 生词本）+ 右侧完整详情卡片（含高亮原句、朗读、收藏、Markdown 追问记录）」随时查看，移动端自动切换为列表→详情视图，支持添加到主屏幕与 `?token=你的密钥` 直达登录。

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

# 4. 设置访问密钥（自定义一串随机密码，桌面端设置与网页端登录共用）
npx wrangler secret put SYNC_TOKEN

# 5. 部署 Worker
npx wrangler deploy
```

部署完成后：
1. 在 Glossa 桌面端「设置 → 通用与存储 → 云同步（Cloudflare Workers）」填入部署后的 Worker 地址与 `SYNC_TOKEN`，点「保存」后即可自动同步（可点「立即同步」完成首次全量同步）。
2. 手机或浏览器打开 `https://<你的worker地址>?token=<SYNC_TOKEN>` 即可直接登录查看（登录后会自动清除地址栏里的 `token` 参数并记住凭证）。

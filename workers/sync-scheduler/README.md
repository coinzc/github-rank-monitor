# Cloudflare Workers 准点调度器（Sync Scheduler）

用于替代 GitHub Actions 自带的 `schedule` 定时队列（高峰整点延迟 5~7 小时），通过 Cloudflare Workers Cron Triggers 在 **北京时间 `07:50` 与 `19:50`（UTC `23:50` 与 `11:50`）** 秒级调用 GitHub `workflow_dispatch` 接口，驱动 `.github/workflows/sync-boards.yml` 准时执行。

- 同步单轮耗时约 6–10 分钟，提前 10 分钟触发可确保用户 **08:00 / 20:00** 打开小程序即可看到最新榜单，且晚间归档稳定落在当日 UTC+8。
- 内置针对网络抖动 / HTTP 429 / 5xx 的最多 3 次指数退避重试；4xx 鉴权/配置错误快速失败并在 Cloudflare Cron Logs 中标红。
- HTTP `fetch` 仅暴露只读 `GET /health`，不提供公网触发入口，防止被外部恶意刷频。

---

## 部署步骤（约 5 分钟）

### 1. 创建最小权限 GitHub Fine-grained PAT

1. 打开 **GitHub -> Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens -> Generate new token**。
2. 配置项：
   - **Token name**：`github-rank-monitor-scheduler`
   - **Expiration**：建议 `1 year`（到期前更换一次）
   - **Repository access**：选择 **Only select repositories** -> 勾选 `coinzc/github-rank-monitor`
   - **Repository permissions**：仅开启 **Actions -> Read and write**，其他权限全部保持 **No access**
3. 生成后复制保存该 Token（仅显示一次）。

### 2. 登录并部署 Worker（推荐命令行）

在仓库根目录执行：

```bash
cd workers/sync-scheduler
npx wrangler login
npx wrangler deploy
npx wrangler secret put GITHUB_TOKEN
# 按提示粘贴上一步生成的 Fine-grained PAT 并回车（输入时无回显）
```

> 如果你的仓库名或默认分支不同，先修改同目录 `wrangler.toml` 中的 `[vars]` 再部署。

### 3. 验证触发是否生效

1. 登录 **Cloudflare Dashboard -> Compute (Workers) -> Workers & Pages -> `github-rank-monitor-scheduler`**。
2. 切到 **Settings -> Triggers -> Cron Triggers**，确认看到 `50 11,23 * * *`。
3. 点击该 Cron 条目右侧的 **Trigger Cron Event**（或先访问 `/health` 确认返回 `{"ok":true,...}`），然后切到 **GitHub -> Actions -> Sync GitHub Trending Boards**，确认几秒内出现一条由 `workflow_dispatch` 触发的新运行记录。

> **上线顺序建议**：先完成上述 Worker 部署并手动验证触发成功，再将本仓库移除了 `schedule:` 的 `.github/workflows/sync-boards.yml` 推送到 GitHub，避免过渡期空窗。

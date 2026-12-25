# 星标雷达（GitHub Rank Monitor）

面向个人主体微信小程序的 **GitHub Trending 榜单监控与开源发现工具**。持续追踪 **日榜 / 周榜 / 月榜 × 18 个主流编程语言（54 个榜单）**，通过每日两次（北京时间 `08:00` 与 `20:00`）运行的 GitHub Actions 采集流水线与微信云开发（CloudBase NoSQL），提供榜单异动追踪、结构化中文「项目速览」、近 30 天在榜轨迹、历史归档回看、全库检索、星标收藏与已读管理。

## 核心特性

- **深空星图专属界面（Deep Astral Telemetry）**：
  - 全场景深邃黑曜石深空底色 +「恒星亮金 × 星轨电光蓝」双信标配色，配合自定义胶囊齐平极坐标天顶舱与双色超采样 TabBar 图标。
  - **榜单页**：统一全宽上榜卡片（`NO.01–03` 金银铜徽标区分）、可展开宏观态势条、吸顶语言与筛选/排序控制栏、快捷收藏与可逆已读标记（含 5 秒撤销条）、编程语言色谱圆点、仅看新上榜 / 隐藏已读筛选与真实历史归档回看。
  - **仓库详情页**：三联内凹座舱仪表（总 Star / Forks / 周期增量）、合规中性「项目速览」档案卡、Canvas 2D **近 30 天蓝金渐变星轨图（含四芒金星终点）**、一键复制仓库链接与原生微信好友转发。
  - **收藏舱 · 全频检索 · 雷达校准台**：按当前微信账号 `_openid` 静默隔离云端同步；收藏页实时标记当前在榜项目；支持按仓库名 / 语言 / 标签 / 中文速览分页检索；支持置顶语言频段排序与已读记录 7 天自动唤醒 / 一键清空。
- **低成本准点采集与归档**：
  - 由 [`workers/sync-scheduler/`](./workers/sync-scheduler)（Cloudflare Workers Cron，北京时间 `07:50` / `19:50`）准点触发 GitHub Actions `workflow_dispatch`，绕开 GitHub 自带 `schedule` 整点拥堵延迟，确保 `08:00` / `20:00` 按时落库；晚间自动定稿当日永久历史归档并清理 7 天前细粒度快照。
  - 中文「项目速览」采用 **90 天缓存复用**、**2,000 字符 README 摘要截断** 与单次同步非首页生成上限（默认 `MAX_BRIEFS_PER_CYCLE=20`，首页 `daily:all` 始终优先且豁免预算），有效控制模型调用开销。

## 仓库结构

- [`shared/`](./shared)：纯 TypeScript 共享领域模块（UTC+8 日历边界、基线快照对比、30 天轨迹投影、收藏筛选、已读标记与 7 天重新唤醒规则、搜索分词与置顶语言排序）。
- [`pipeline/`](./pipeline)：Node.js 22 定时采集流水线（`runSyncCycle`、GitHub Trending HTML 解析、GitHub REST 元数据与 README 摘录拉取、OpenAI 兼容「项目速览」生成与熔断、CloudBase Admin SDK 写入适配器）。
- [`workers/sync-scheduler/`](./workers/sync-scheduler)：零依赖 Cloudflare Workers Cron 调度器，按北京时间 `07:50` / `19:50` 秒级触发 GitHub Actions `workflow_dispatch`（含指数退避重试与只读 `/health` 探针）。
- [`miniprogram/`](./miniprogram)：原生 TypeScript + TDesign 微信小程序客户端，包含 **榜单**、**收藏**、**我的**、**全部已读记录**、**仓库详情**、**搜索** 6 个页面，以及胶囊度量（`nav-metrics.ts`）、语言色谱（`language-colors.ts`）与 Canvas 2D 轨道图（`trajectory-canvas.ts`）工具模块。
- [`docs/`](./docs)：架构决策记录（[`docs/adr/`](./docs/adr)）、CloudBase 权限规则与索引配置清单（[`docs/cloudbase/`](./docs/cloudbase)）以及单人维护者[上线部署与验收指南](./docs/launch-and-provisioning.md)。
- [`tests/`](./tests)：上线就绪与合规审计（`launch-readiness.test.ts`）。
- [`GLOSSARY.md`](./GLOSSARY.md)：核心领域术语表。

## 常用命令

```bash
pnpm install        # 安装工作区依赖
pnpm typecheck      # 构建 @github-rank-monitor/shared 并执行全仓库 TypeScript 类型检查
pnpm test           # 运行全部 Vitest 测试（shared、pipeline 与上线就绪审计）
pnpm audit:launch   # 运行 CloudBase 清单、ADR-0001 合规边界与 2 MB 主包体积审计
pnpm sync           # 在本地手动执行一次采集同步（自动读取根目录 .env）
```

## 生产环境配置与上线

请按 [`docs/launch-and-provisioning.md`](./docs/launch-and-provisioning.md) 中的步骤完成 CloudBase 集合、权限、索引配置、GitHub Actions Secrets / Variables（含可选 `MAX_BRIEFS_PER_CYCLE`）配置、微信开发者工具 `构建 npm` 与上线前人工验收。

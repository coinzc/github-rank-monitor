# GitHub Rank Monitor

面向个人主体微信小程序的 **GitHub Trending 榜单监控工具**：持续追踪日榜 / 周榜 / 月榜与 18 个主流编程语言榜单（`Language Scope`），通过每日两次（北京时间 08:00 与 20:00）运行的 GitHub Actions 采集流水线与微信云开发（CloudBase NoSQL）提供榜单异动、中文「项目速览」（90 天缓存）、近 30 天在榜轨迹、历史归档回看、全库搜索、收藏与已读管理。

## 仓库结构

- [`shared/`](./shared)：纯 TypeScript 共享领域模块（UTC+8 日历边界、基线快照对比、30 天轨迹投影、收藏筛选、已读标记与 7 天重新唤醒规则、搜索分词与置顶语言排序）。
- [`pipeline/`](./pipeline)：Node.js 22 定时采集流水线（`runSyncCycle`、GitHub Trending HTML 解析、GitHub REST 元数据/README 拉取、OpenAI 兼容「项目速览」生成与 CloudBase Admin SDK 写入适配器）。
- [`miniprogram/`](./miniprogram)：原生 TypeScript + TDesign 微信小程序客户端（**榜单**、**收藏**、**我的**、**仓库详情**、**搜索** 5 个页面）。
- [`docs/`](./docs)：架构决策记录（[`docs/adr/`](./docs/adr)）、CloudBase 权限规则与索引配置清单（[`docs/cloudbase/`](./docs/cloudbase)）以及单人维护者[上线部署与验收指南](./docs/launch-and-provisioning.md)。
- [`GLOSSARY.md`](./GLOSSARY.md)：核心领域术语表。

## 常用命令

```bash
pnpm install        # 安装工作区依赖
pnpm typecheck      # 构建 @github-rank-monitor/shared 并执行全仓库 TypeScript 类型检查
pnpm test           # 运行全部 Vitest 测试（shared、pipeline、上线就绪审计）
pnpm audit:launch   # 运行 CloudBase 清单、ADR-0001 合规边界与 2 MB 主包体积审计
pnpm sync           # 在本地手动执行一次采集同步（自动读取根目录 .env）
```

## 生产环境配置与上线

请按 [`docs/launch-and-provisioning.md`](./docs/launch-and-provisioning.md) 中的步骤完成 CloudBase 集合、权限、索引配置、GitHub Actions Secrets 配置、微信开发者工具 `构建 npm` 与上线前人工验收。

# 上线部署与验收指南

本指南面向单人维护者，完整说明如何初始化微信云开发（CloudBase）、配置 GitHub Actions Secrets、触发首次榜单采集、在微信开发者工具（WeChat DevTools）中构建与核查个人主体合规项（ADR-0001），并完成上线前的全链路人工验收。

---

## 1. 前置准备

- 已注册**个人主体微信小程序 AppID**（微信公众平台）。
- 已为该小程序 AppID 开通**微信云开发（CloudBase）**环境。
- 本地已安装**微信开发者工具（WeChat DevTools）**。
- 本地已安装 **Node.js 22+** 与 **pnpm 10+**。
- 准备一个 **OpenAI 兼容接口的 API Key**（首次跑通采集可不填；配置后自动生成结构化中文「项目速览」）。

---

## 2. 初始化 CloudBase 集合、权限与索引

### 2.1 创建 6 个数据库集合

在 **微信开发者工具 -> 云开发控制台 -> 数据库**（或腾讯云 CloudBase 控制台）中，按以下精确名称创建 6 个集合：

| 集合名称 | 用途 | 权限模式 |
| --- | --- | --- |
| `board_latest` | 预聚合的最新榜单读模型（`_id` = `<period>:<languageScope>`） | 自定义安全规则（`read: true`, `write: false`） |
| `snapshots` | 最近 7 天每次采集快照 + 永久 UTC+8 日终历史归档 | 自定义安全规则（`read: true`, `write: false`） |
| `repositories` | 仓库元数据、90 天中文「项目速览」缓存、搜索字段与近 30 天轨迹 | 自定义安全规则（`read: true`, `write: false`） |
| `reader_preferences` | 用户置顶语言顺序偏好 | 内置 **仅创建者可读写** |
| `reader_bookmarks` | 用户收藏列表 | 内置 **仅创建者可读写** |
| `reader_read_markers` | 用户已读记录 | 内置 **仅创建者可读写** |

### 2.2 配置集合权限

机器可读的权威权限清单位于 [`docs/cloudbase/security-rules.json`](./cloudbase/security-rules.json)。

1. **榜单数据集合（`board_latest`、`snapshots`、`repositories`）—— 使用「自定义安全规则」：**
   在各集合的 **权限设置** 中选择 **自定义安全规则**，填入：

   ```json
   {
     "read": true,
     "write": false
   }
   ```

   > **重要提示：** 请**不要**对这 3 个集合使用内置的「所有用户可读，仅创建者可读写」预设——该预设会允许小程序客户端任意新增文档。使用 `"write": false` 可彻底拦截客户端写入，而 GitHub Actions 流水线通过 CloudBase Node Admin SDK 写入（不受客户端安全规则限制）。

2. **用户状态集合（`reader_preferences`、`reader_bookmarks`、`reader_read_markers`）—— 使用内置「仅创建者可读写」：**
   在各集合的 **权限设置** 中直接选择内置简单权限 **仅创建者可读写**。

   > **重要提示：** 请**不要**将这 3 个用户状态集合切换为自定义安全规则（`doc._openid == auth.openid`）。CloudBase 仅在内置 **仅创建者可读写** 模式下会自动向客户端查询（`.orderBy(...).get()`、`.where({ slugKey })`）与 `.doc(_id).update()/remove()` 注入 `_openid == 当前用户` 过滤；如果改用自定义安全规则，客户端未显式携带 `_openid: '{openid}'` 条件会直接报 `PERMISSION_DENIED`。

### 2.3 创建必需数据库索引

机器可读的权威索引清单位于 [`docs/cloudbase/indexes.json`](./cloudbase/indexes.json)。在 **数据库 -> 对应集合 -> 索引管理** 中创建以下索引：

| 集合名称 | 索引名称 | 字段与排序方向 | 是否必需 | 对应查询 |
| --- | --- | --- | --- | --- |
| `board_latest` | *（仅默认 `_id` 主键）* | `_id: ASC`（内置） | 内置 | 榜单页单次主键读取 |
| `snapshots` | `idx_snapshots_board_archive_date` | `boardKey: ASC`, `isDailyArchive: ASC`, `dateKey: DESC` | 必需 | 流水线基线快照范围查询与超 7 天细粒度快照清理 |
| `snapshots` | `idx_snapshots_board_captured` | `boardKey: ASC`, `capturedAt: DESC` | 可选 | 运维排查时按采集时间查看近期快照 |
| `repositories` | `idx_repositories_stars_id` | `totalStars: DESC`, `_id: ASC` | 必需 | 站内搜索「总 Star 最高」排序的确定性 20 条分页查询，避免内存排序超限 |
| `repositories` | `idx_repositories_latest_ranked_id` | `latestRankedAt: DESC`, `_id: ASC` | 必需 | 站内搜索「最近上榜」排序的确定性 20 条分页查询，避免内存排序超限 |
| `reader_preferences` | `idx_reader_preferences_openid_updated` | `_openid: ASC`, `updatedAt: DESC` | 必需 | 按 `_openid` 读取最新置顶语言偏好 |
| `reader_bookmarks` | `idx_reader_bookmarks_openid_bookmarked` | `_openid: ASC`, `bookmarkedAt: DESC` | 必需 | 按 `_openid` 倒序分页拉取收藏列表 |
| `reader_bookmarks` | `idx_reader_bookmarks_openid_slug` | `_openid: ASC`, `slugKey: ASC` | 必需 | 按 `_openid` + `slugKey` 新增/移除单条收藏 |
| `reader_read_markers` | `idx_reader_read_markers_openid_last_read` | `_openid: ASC`, `lastReadAt: DESC` | 必需 | 按 `_openid` 倒序加载最近 400 条已读记录 |
| `reader_read_markers` | `idx_reader_read_markers_openid_slug` | `_openid: ASC`, `slugKey: ASC` | 必需 | 按 `_openid` + `slugKey` 更新单条已读记录 |

---

## 3. 配置 GitHub Actions Secrets 并触发首次采集

### 3.1 创建腾讯云 API 密钥（供 Admin SDK 写入）

在腾讯云 CAM 控制台创建一个最小权限子账号并生成 API 密钥（`TCB_SECRET_ID` 与 `TCB_SECRET_KEY`），仅授权目标云开发环境权限。切勿将密钥提交到代码仓库。

### 3.2 在 GitHub 仓库中添加 Secrets

进入 **GitHub 仓库 -> Settings -> Secrets and variables -> Actions**，添加以下 Secrets：

| Secret 名称 | 是否必填 | 说明 |
| --- | --- | --- |
| `TCB_ENV_ID` | 必填 | 目标微信云开发环境 ID |
| `TCB_SECRET_ID` | 必填 | 腾讯云 API SecretId（Admin SDK 写入用） |
| `TCB_SECRET_KEY` | 必填 | 腾讯云 API SecretKey（Admin SDK 写入用） |
| `LLM_BASE_URL` | 推荐 | OpenAI 兼容接口地址（如 `https://api.deepseek.com/v1`） |
| `LLM_API_KEY` | 推荐 | 对应的 API Key |
| `LLM_MODEL` | 推荐 | 模型名称（如 `deepseek-chat`） |

`GITHUB_TOKEN` 由 GitHub Actions 自动注入（见 `.github/workflows/sync-boards.yml`），用于认证 GitHub REST 元数据与 README 摘要请求。如需调整单次非主榜「项目速览」生成上限（默认 `20`，设为 `0` 则仅为主页 `daily:all` 生成），可在仓库 **Variables** 中配置 `MAX_BRIEFS_PER_CYCLE`。

### 3.3 触发并验证首次同步

1. 打开 **GitHub -> Actions -> Sync GitHub Trending Boards**（`.github/workflows/sync-boards.yml`），点击 **Run workflow**（`workflow_dispatch`）手动触发一次采集。
   - 也可以先在本地测试：复制 `.env.example` 为 `.env`（已加入 `.gitignore`），填入配置后运行 `pnpm sync`（CLI 会自动读取根目录 `.env`，且不覆盖已有终端环境变量）。
2. 确认工作流执行成功（退出码 `0`，覆盖全部 54 个追踪榜单 = 3 个周期 × 18 个语言范围）。
3. 在云开发控制台核对数据：
   - `board_latest` 中已生成 `daily:all`、`weekly:all`、`monthly:all`、`daily:python` 等文档；首日冷启动时 `isColdStart: true`（在次日产生基线快照前自动隐藏 `NEW` 与排名波动标签）。
   - `snapshots` 中每次运行都会写入一条细粒度快照（`isDailyArchive: false`），并同步更新当天 UTC+8 归档文档（`isDailyArchive: true`，`_id: "<boardKey>#YYYY-MM-DD"`）；当日文档会在北京时间 20:00 运行后定稿永久留存。
   - `repositories` 中已生成规范化的 `owner__name` 文档，包含 `brief`（90 天缓存、README 截断 2,000 字符）、`searchText`、`searchTokens`、`latestRankedAt` 与 `trajectory`。
4. **配置 Cloudflare Workers 准点定时触发器**（替代 GitHub Actions 自带 `schedule` 整点排队延迟）：
   - 按 [`workers/sync-scheduler/README.md`](../workers/sync-scheduler/README.md) 创建仅含 `Actions: Read and write` 权限的 Fine-grained PAT，写入 `GITHUB_TOKEN` Secret 并部署 Worker（`crons = ["50 11,23 * * *"]`，对应北京时间 `07:50` 与 `19:50` 提前 10 分钟触发，确保 `08:00` 与 `20:00` 准时落库且晚间归档不跨日）。

---

## 4. 在微信开发者工具中配置与构建小程序

1. 安装依赖并构建 `@github-rank-monitor/shared`：
   ```bash
   pnpm install
   pnpm build:shared
   ```
2. 在根目录 `project.config.json` 中将 `"appid"` 修改为你自己的个人主体小程序 AppID。
3. 如果你的小程序绑定了多个云开发环境，在 `miniprogram/config.ts` 中填入 `CLOUDBASE_ENV_ID`（留空 `""` 时默认使用当前 AppID 绑定的默认云环境）。
4. 使用 **微信开发者工具（WeChat DevTools）** 打开仓库根目录：
   - 执行 **工具 -> 构建 npm**，为 `@github-rank-monitor/shared` 和 `tdesign-miniprogram` 生成 `miniprogram/miniprogram_npm/`。
   - *pnpm 提示：* 如果你的微信开发者工具版本在执行 **构建 npm** 时无法识别 `miniprogram/node_modules` 下的 pnpm 符号链接，可在本地新建 `.npmrc` 写入 `node-linker=hoisted`，重新执行 `pnpm install` 后再构建 npm。
   - 在 **详情 -> 本地设置** 中确认已生效 `project.config.json` 配置：启用 TypeScript 编译、开启代码压缩，并勾选 **上传时过滤无依赖文件（`ignoreUploadUnusedFiles`）**。
5. 预览或上传前在本地运行全量自动化校验：
   ```bash
   pnpm typecheck
   pnpm test
   pnpm audit:launch
   ```
6. 在 **微信开发者工具 -> 详情 -> 代码依赖分析** 中确认主包体积远低于微信 **2 MB** 上限（业务源码 + `@github-rank-monitor/shared` + 实际引用的 TDesign 组件在压缩与无依赖过滤后通常约 300–450 KB）。

---

## 5. 个人主体微信小程序审核自查清单（ADR-0001）

提交微信公开审核前逐项确认：

- [ ] **零 `<web-view>` 组件**（已由 `pnpm audit:launch` 自动校验）。
- [ ] **零完整 README 站内渲染**（仅展示结构化中文「项目速览」或仓库原始简介）。
- [ ] **零 GitHub OAuth / PAT 登录流程**（仅基于微信 `_openid` 静默同步，冷启动零登录墙）。
- [ ] **零 UGC 内容输入**（无评论区、无 `<textarea>`、无用户公开发帖）。
- [ ] **中性编辑态文案**（统一使用「项目速览」，无任何“AI 生成 / AI 对话 / 大模型”宣传字样）。
- [ ] **主包体积 < 2 MB**（在微信开发者工具上传弹窗中复核）。
- [ ] **用户隐私保护指引**：在微信公众平台后台如实声明剪贴板权限用途（`wx.setClipboardData`，用于一键复制 GitHub 仓库链接）。

---

## 6. 全链路人工验收清单（WeChat DevTools 与真机预览）

在微信开发者工具模拟器及真机预览中，对接线上 CloudBase 环境完成以下验证：

1. **冷启动与榜单页（Board）**
   - [ ] 打开即展示 `daily:all` 榜单，顶部深色雷达屏与导航栏衔接并播放一次扫描动画，无登录弹窗；正确展示两位数字排名、`owner/` 眉标与仓库名、主语言、总 Star、琥珀色周期增量、一句话速览及北京时间（UTC+8）扫描时间。
   - [ ] 切换周期（`日榜` / `周榜` / `月榜`）与语言胶囊正常加载；下拉刷新可更新当前榜单并重新触发一次雷达扫描。
   - [ ] 首日冷启动（`isColdStart: true`）隐藏排名变化与 `✦新` 标签；次日有基线快照后正确展示 `✦新`、`▲`/`▼`/`—`、`连榜 N 天`（日榜）与 `累计上榜 N 次`（周榜/月榜）。
2. **历史日期回看**
   - [ ] 选择过去的 UTC+8 日期可加载历史归档快照，筛选栏下方展示琥珀边线历史提示条（`历史归档 · YYYY-MM-DD`），点击 `返回今日` 恢复实时榜单。
3. **站内搜索**
   - [ ] 点击榜单页搜索入口进入「搜索收录仓库」自定义顶栏页；空闲态展示本地「最近搜索」（支持一键清空）、「主流编程语言」「热门技术方向」及收录范围提示；输入带 350 ms 防抖，支持「总 Star 最高 / 最近上榜」双排序与语言范围筛选，匹配关键词在仓库名、速览与标签中高亮展示，并直接显示已读/收藏状态与快捷收藏按钮，支持分页 `加载更多`，点击结果跳转仓库详情页。
4. **仓库详情页、30 天轨迹图、复制链接与转发**
   - [ ] 展示墨夜 Hero、3 列读数条（总 Star、Forks、周期增量）、完整「项目速览」（缺失时优雅降级为原始英文简介）、主语言、开源协议、最近上榜时间及 `已读` 状态。
   - [ ] 近 30 天 Canvas 2D 趋势图正常渲染（终点为琥珀四角星 ✦），支持 `Star 走势` 与 `排名轨迹` 切换，不为未上榜日期虚构数据点。
   - [ ] 点击 `复制 GitHub 链接` 正确复制 `https://github.com/<owner>/<name>` 并弹出成功提示。
   - [ ] 点击 `转发给好友` 拉起微信原生转发，卡片标题信息清晰，点击卡片可直接打开同一仓库详情页。
5. **收藏页（Bookmarks）与云端持久化**
   - [ ] 在详情页点击 `☆ 收藏` / `★ 已收藏` 写入 `reader_bookmarks`，收藏页按收藏时间倒序展示并显示信号蓝竖条与 `● 在榜` 标记；本地关键词筛选即时生效，支持一键移除与下拉刷新。
6. **已读标记与未读筛选**
   - [ ] 打开详情页或在榜单行点击 `标为已读` 后，榜单页对应条目降为次要色并显示 `已读`；切换 `隐藏已读`、`仅新上榜` 及两者组合筛选结果准确。
   - [ ] 超过 7 天前已读的仓库若再次作为新上榜条目进入榜单，自动恢复为未读状态。
7. **「我的」页面（置顶语言、已读历史与关于）**
   - [ ] 在置顶语言管理中添加、取消置顶（`×`）、上移/下移（`↑`/`↓`）与恢复默认，静默保存到 `reader_preferences`，切回榜单页立即按新顺序展示语言栏。
   - [ ] 浏览最近已读记录可点击进入仓库详情；点击底部 `清空全部已读记录` 弹出二次确认框，确认后清空 `reader_read_markers` 中全部已读文档，切回榜单页所有条目立即恢复未读。
   - [ ] 「关于与数据说明」清晰展示 GitHub Trending 数据来源、每日 `08:00` / `20:00` 扫描与归档时间轴及静默同步说明。
8. **CloudBase 权限隔离验证**
   - [ ] 在开发者工具控制台尝试向 `board_latest` / `snapshots` / `repositories` 写入测试数据，确认被安全规则拒绝。
   - [ ] 使用两个不同微信账号登录预览，确认双方无法读取或修改彼此的 `reader_preferences`、`reader_bookmarks`、`reader_read_markers`。

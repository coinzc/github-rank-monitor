# Launch & Provisioning Guide

This guide walks a solo maintainer through provisioning WeChat CloudBase, configuring GitHub Actions Secrets, triggering the first **Board** sync cycle, verifying personal WeChat Mini Program compliance (ADR-0001), and running the end-to-end acceptance checklist in WeChat DevTools.

---

## 1. Prerequisites

- A registered **personal-entity WeChat Mini Program AppID** (WeChat Official Accounts Platform).
- An activated **WeChat CloudBase** environment bound to that Mini Program AppID.
- **WeChat DevTools** installed locally.
- **Node.js 22+** and **pnpm 10+**.
- An **OpenAI-compatible LLM API key** (optional for initial testing, required to populate Chinese **Briefs**).

---

## 2. Provision CloudBase Collections, Security Rules, and Indexes

### 2.1 Create the 6 Collections

In **WeChat DevTools -> Cloud Development Console -> Database** (or Tencent CloudBase Console), create these exact 6 collections:

| Collection | Purpose | Permission Mode |
| --- | --- | --- |
| `board_latest` | Pre-aggregated latest **Board** read documents (`_id` = `<period>:<languageScope>`) | Custom Security Rules (`read: true`, `write: false`) |
| `snapshots` | 7-day 2-hour **Snapshots** + permanent UTC+8 daily archive **Snapshots** | Custom Security Rules (`read: true`, `write: false`) |
| `repositories` | Canonical **Repository** metadata, 30-day **Brief** cache, search index, 30-day **Trajectory** | Custom Security Rules (`read: true`, `write: false`) |
| `reader_preferences` | Per-**Reader** pinned **Language Scope** order | Built-in **仅创建者可读写** |
| `reader_bookmarks` | Per-**Reader** **Bookmark** list | Built-in **仅创建者可读写** |
| `reader_read_markers` | Per-**Reader** **Read Marker** history | Built-in **仅创建者可读写** |

### 2.2 Apply Collection Permissions

The canonical machine-readable manifest lives in [`docs/cloudbase/security-rules.json`](./cloudbase/security-rules.json).

1. **Ranking collections (`board_latest`, `snapshots`, `repositories`) — Custom Security Rules (自定义安全规则):**
   Select **Custom Security Rules** and paste:

   ```json
   {
     "read": true,
     "write": false
   }
   ```

   > **Important:** Do **not** use CloudBase's built-in "所有用户可读，仅创建者可读写" preset on ranking collections — that preset allows any Mini Program client to insert arbitrary documents. Setting `"write": false` blocks all client writes while the GitHub Actions pipeline writes via the CloudBase Node Admin SDK (which bypasses client rules).

2. **Reader collections (`reader_preferences`, `reader_bookmarks`, `reader_read_markers`) — Built-in Simple Permission (`仅创建者可读写`):**
   Select the built-in **仅创建者可读写** permission preset on all three collections.

   > **Important:** Do **not** switch Reader collections to Custom Security Rules (`doc._openid == auth.openid`). CloudBase's built-in **仅创建者可读写** automatically injects `_openid == caller` on client queries (`.orderBy(...).get()`, `.where({ slugKey })`) and `.doc(_id).update()/remove()` calls, whereas Custom Security Rules require every client query to explicitly declare `_openid: '{openid}'` in `.where(...)` or fail with `PERMISSION_DENIED`.

### 2.3 Create Required Database Indexes

The canonical machine-readable manifest lives in [`docs/cloudbase/indexes.json`](./cloudbase/indexes.json). Create the required indexes in **Database -> Collection -> Index Management**:

| Collection | Index Name | Fields & Direction | Required | Query Covered |
| --- | --- | --- | --- | --- |
| `board_latest` | *(primary `_id` only)* | `_id: ASC` (built-in) | Built-in | Single-read Board load |
| `snapshots` | `idx_snapshots_board_archive_date` | `boardKey: ASC`, `isDailyArchive: ASC`, `dateKey: DESC` | Yes | **Baseline Snapshot** lookup & >7-day fine **Snapshot** pruning |
| `snapshots` | `idx_snapshots_board_captured` | `boardKey: ASC`, `capturedAt: DESC` | Optional | Manual operational inspection of recent 2-hour **Snapshots** |
| `repositories` | `idx_repositories_stars_id` | `totalStars: DESC`, `_id: ASC` | Yes | Deterministic paginated in-app search sorting (`searchText` regex filter + bounded 20-doc pagination) |
| `reader_preferences` | `idx_reader_preferences_openid_updated` | `_openid: ASC`, `updatedAt: DESC` | Yes | Latest pinned **Language Scope** doc per **Reader** |
| `reader_bookmarks` | `idx_reader_bookmarks_openid_bookmarked` | `_openid: ASC`, `bookmarkedAt: DESC` | Yes | Reverse-chronological **Bookmark** pagination |
| `reader_bookmarks` | `idx_reader_bookmarks_openid_slug` | `_openid: ASC`, `slugKey: ASC` | Yes | Per-**Reader** **Bookmark** upsert & removal |
| `reader_read_markers` | `idx_reader_read_markers_openid_last_read` | `_openid: ASC`, `lastReadAt: DESC` | Yes | Newest-first **Read Marker** hydration (400 cap) |
| `reader_read_markers` | `idx_reader_read_markers_openid_slug` | `_openid: ASC`, `slugKey: ASC` | Yes | Per-**Reader** **Read Marker** upsert |

---

## 3. Configure GitHub Actions Secrets & Trigger First Sync

### 3.1 Create Tencent Cloud API Key (for CloudBase Admin SDK)

Create a least-privilege Tencent Cloud CAM sub-account / API key authorized for your CloudBase environment (`TCB_SECRET_ID` and `TCB_SECRET_KEY`). Never commit secrets to the repository.

### 3.2 Add Repository Secrets in GitHub

In **GitHub Repository -> Settings -> Secrets and variables -> Actions**, add:

| Secret | Required | Description |
| --- | --- | --- |
| `TCB_ENV_ID` | Yes | Target WeChat CloudBase environment ID |
| `TCB_SECRET_ID` | Yes | Tencent Cloud API SecretId for Admin SDK writes |
| `TCB_SECRET_KEY` | Yes | Tencent Cloud API SecretKey for Admin SDK writes |
| `LLM_BASE_URL` | Recommended | OpenAI-compatible base URL (e.g. `https://api.deepseek.com/v1`) |
| `LLM_API_KEY` | Recommended | API key for the OpenAI-compatible endpoint |
| `LLM_MODEL` | Recommended | Model identifier (e.g. `deepseek-chat`) |

`GITHUB_TOKEN` is injected automatically by GitHub Actions (`.github/workflows/sync-boards.yml`) to authenticate GitHub REST metadata and README requests.

### 3.3 Trigger and Verify the First Sync Run

1. Open **GitHub -> Actions -> Sync GitHub Trending Boards** (`.github/workflows/sync-boards.yml`) and click **Run workflow** (`workflow_dispatch`).
   - Optionally test locally first by copying `.env.example` to `.env` (gitignored), filling in values, and running `pnpm sync` (the pipeline CLI automatically loads the repo-root `.env` when present without overriding existing shell variables).
2. Confirm the job finishes with exit code `0` (all 54 tracked **Boards** = 3 **Periods** × 18 curated **Language Scopes**).
3. In CloudBase Console, verify:
   - `board_latest` has documents such as `daily:all`, `weekly:all`, `monthly:all`, `daily:python`, etc., with `isColdStart: true` on Day 1 (hiding misleading `NEW` badges until a **Baseline Snapshot** exists).
   - `snapshots` contains both fine **Snapshots** (`isDailyArchive: false`) and the current UTC+8 day's upserted archive (`isDailyArchive: true`, `_id: "<boardKey>#YYYY-MM-DD"`), which is refreshed throughout the day and stabilizes after the 23:55 UTC+8 run.
   - `repositories` contains normalized `owner__name` documents with `brief`, `searchText`, `searchTokens`, `latestRankedAt`, and `trajectory`.
4. Confirm scheduled runs trigger every 2 hours (`cron: "55 1-23/2 * * *"`).

---

## 4. Configure and Build the Mini Program in WeChat DevTools

1. Install dependencies and build `@github-rank-monitor/shared`:
   ```bash
   pnpm install
   pnpm build:shared
   ```
2. Update your personal Mini Program AppID in `project.config.json` (`"appid"`).
3. If your AppID has multiple CloudBase environments, set `CLOUDBASE_ENV_ID` in `miniprogram/config.ts` (leave empty `""` to use the AppID's default CloudBase environment).
4. Open the repository root in **WeChat DevTools**:
   - Run **Tools -> Build npm (工具 -> 构建 npm)** so `miniprogram/miniprogram_npm/` is generated for `@github-rank-monitor/shared` and `tdesign-miniprogram`.
   - *pnpm note:* If your WeChat DevTools version fails to follow pnpm symlinks under `miniprogram/node_modules` during **Build npm**, add `node-linker=hoisted` to a local `.npmrc` and re-run `pnpm install` before building npm.
   - Confirm **Details -> Local Settings** reflects `project.config.json`: TypeScript compiler enabled, code minification enabled, and **Ignore unused files on upload (`ignoreUploadUnusedFiles`)** enabled.
5. Verify automated checks locally before previewing or uploading:
   ```bash
   pnpm typecheck
   pnpm test
   pnpm audit:launch
   ```
6. In **WeChat DevTools -> Details -> Code Dependency Analysis (代码依赖分析)**, confirm the main package size is well below WeChat's **2 MB** limit (source + `@github-rank-monitor/shared` + referenced TDesign components is typically ~300–450 KB after minification and unused-file pruning).

---

## 5. Personal Mini Program Review Checklist (ADR-0001)

Confirm all items before submitting for WeChat public review:

- [ ] **Zero `<web-view>` components** (verified automatically by `pnpm audit:launch`).
- [ ] **Zero full in-app README rendering** (only structured editorial **Briefs** or original short GitHub descriptions).
- [ ] **Zero GitHub OAuth / PAT login flows** (silent WeChat `_openid` persistence only; zero login wall on launch).
- [ ] **Zero UGC features** (no comments, no textareas, no public user posting).
- [ ] **Neutral editorial copy** ("项目速览") with zero overt AI-generation / chat branding.
- [ ] **Main package < 2 MB** confirmed in WeChat DevTools build/upload dialog.
- [ ] **Privacy protection guide** in WeChat Mini Program Admin Console accurately declares clipboard usage (`wx.setClipboardData` for one-tap GitHub URL copying).

---

## 6. End-to-End Manual Acceptance Checklist (WeChat DevTools & Real Device)

Run through every flow in WeChat DevTools simulator and real-device preview against your live CloudBase environment:

1. **Cold Launch & Board Tab**
   - [ ] Opens directly into `daily:all` **Board** with zero login prompt; renders rank, `owner/name`, primary language, total stars, Period star gain, **Brief** one-line positioning (`项目速览`), and UTC+8 capture timestamp.
   - [ ] Switching **Period** (`日榜` / `周榜` / `月榜`) and **Language Scope** pills loads each **Board** cleanly; pull-to-refresh updates the active **Board**.
   - [ ] On Day-1 cold start (`isColdStart: true`), rank delta and `NEW` badges stay hidden; after a prior **Baseline Snapshot** exists, `NEW`, `↑`/`↓`/`—`, `连榜 N 天` (daily), and `累计上榜 N 次` (weekly/monthly) display accurately.
2. **Historical Date Picker**
   - [ ] Selecting a past UTC+8 date loads the archived **Snapshot**, displays the historical banner (`正在查看历史归档 · YYYY-MM-DD`), and tapping `返回今日` restores the live **Board**.
3. **In-App Search**
   - [ ] Tapping the search bar on the **Board** tab opens Search; typing is debounced (350 ms), matches `owner/name`, language, tags, and Chinese **Brief** text, supports paginated `加载更多`, and opens the **Repository** detail page on tap.
4. **Repository Detail, Trajectory Chart, Copy & Share**
   - [ ] Displays full structured **Brief** (or original description fallback), metrics (stars, forks, Period gain, primary language, license, latest ranked timestamp), and `已记为已读` confirmation tag.
   - [ ] 30-day **Trajectory** Canvas 2D chart renders cleanly and switches between `Star 走势` and `排名轨迹` without fabricating unranked days.
   - [ ] `复制 GitHub 链接` copies `https://github.com/<owner>/<name>` with confirmation feedback.
   - [ ] `转发给好友` opens native WeChat share with an informative card title and deep-links back to the same **Repository** detail page.
5. **Bookmarks Tab & Persistence**
   - [ ] Toggling `收藏` on the detail page persists to `reader_bookmarks`, displays reverse-chronologically on the **Bookmarks** tab with live `当前在榜` indicator, filters locally by keyword instantaneously, and supports one-tap removal and pull-to-refresh.
6. **Read Markers & Unread Filtering**
   - [ ] Opening a detail page or tapping `标为已读` on a **Rank Entry** marks it muted on the **Board** tab; toggling `隐藏已读` and `仅新上榜` filters accurately (including combined filters).
   - [ ] A **Repository** read > 7 days ago re-surfaces as unread if it re-enters as a new entry.
7. **Me Tab (Pinned Languages, Read History & About)**
   - [ ] Selecting, unpinning, reordering (`上移`/`下移`), and resetting default **Language Scopes** persists silently to `reader_preferences` and immediately reorders the **Board** tab language bar on return.
   - [ ] Viewing recent **Read Marker** history navigates to detail on tap; tapping `清空全部已读` requires modal confirmation, clears all Read Marker documents in `reader_read_markers`, and immediately restores unread states on the **Board** tab.
   - [ ] About section clearly communicates GitHub Trending data source, 2-hour update cadence, UTC+8 archival rules, and silent sync.
8. **CloudBase Permission Isolation**
   - [ ] Attempting a client write to `board_latest` / `snapshots` / `repositories` from DevTools console is rejected by security rules.
   - [ ] Two different WeChat accounts cannot read or modify each other's `reader_preferences`, `reader_bookmarks`, or `reader_read_markers`.

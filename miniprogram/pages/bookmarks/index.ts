import {
  filterBookmarks,
  repositoryDocId,
  type BookmarkViewItem,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  loadEnrichedBookmarks,
  removeBookmark,
} from "../../services/bookmark-service";
import { formatCompactNumber, formatUtc8DateTime } from "../../utils/format";

type PageStatus = "loading" | "ready" | "error";

interface DisplayBookmark extends BookmarkViewItem {
  readonly totalStarsLabel: string;
  readonly briefOneLineText: string;
  readonly bookmarkedAtLabel: string;
}

interface BookmarksPageData {
  status: PageStatus;
  keyword: string;
  totalCount: number;
  bookmarks: DisplayBookmark[];
  errorMessage: string;
}

interface BookmarksPageCustom {
  requestSequence: number;
  allBookmarks: BookmarkViewItem[];
  removingSlugs: Set<string>;
  loadBookmarks(isRefresh?: boolean): Promise<void>;
  applyFilter(): void;
  onKeywordInput(event: WechatMiniprogram.Input): void;
  onClearKeyword(): void;
  onTapBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onRemoveBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onRetry(): void;
}

function toDisplayBookmarks(
  items: readonly BookmarkViewItem[],
): DisplayBookmark[] {
  return items.map((entry) => ({
    ...entry,
    totalStarsLabel: formatCompactNumber(entry.totalStars),
    briefOneLineText:
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "",
    bookmarkedAtLabel: formatUtc8DateTime(entry.bookmarkedAt),
  }));
}

Page<BookmarksPageData, BookmarksPageCustom>({
  requestSequence: 0,
  allBookmarks: [],
  removingSlugs: new Set<string>(),

  data: {
    status: "loading",
    keyword: "",
    totalCount: 0,
    bookmarks: [],
    errorMessage: "",
  },

  onShow() {
    void this.loadBookmarks(this.allBookmarks.length > 0);
  },

  onPullDownRefresh() {
    void this.loadBookmarks(true);
  },

  onRetry() {
    void this.loadBookmarks(false);
  },

  onKeywordInput(event) {
    this.setData({ keyword: event.detail.value ?? "" });
    this.applyFilter();
  },

  onClearKeyword() {
    if (!this.data.keyword) {
      return;
    }
    this.setData({ keyword: "" });
    this.applyFilter();
  },

  onTapBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}`,
    });
  },

  async onRemoveBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    const key = repositoryDocId(slug);
    if (this.removingSlugs.has(key)) {
      return;
    }

    const previous = [...this.allBookmarks];
    this.removingSlugs.add(key);
    this.allBookmarks = this.allBookmarks.filter(
      (entry) => repositoryDocId(entry.slug) !== key,
    );
    this.applyFilter();

    try {
      await removeBookmark(slug);
      wx.showToast({ title: "已取消收藏", icon: "none" });
    } catch (error) {
      console.error("Failed to remove bookmark:", slug, error);
      this.allBookmarks = previous;
      this.applyFilter();
      wx.showToast({ title: "取消收藏失败，请重试", icon: "none" });
    } finally {
      this.removingSlugs.delete(key);
    }
  },

  applyFilter() {
    const filtered = filterBookmarks(this.allBookmarks, this.data.keyword);
    this.setData({
      totalCount: this.allBookmarks.length,
      bookmarks: toDisplayBookmarks(filtered),
    });
  },

  async loadBookmarks(isRefresh = false) {
    const requestId = ++this.requestSequence;
    if (!isRefresh) {
      this.setData({ status: "loading", errorMessage: "" });
    }

    try {
      const enriched = await loadEnrichedBookmarks(true);
      if (requestId !== this.requestSequence) {
        return;
      }

      this.allBookmarks = enriched;
      const filtered = filterBookmarks(this.allBookmarks, this.data.keyword);
      this.setData({
        status: "ready",
        totalCount: this.allBookmarks.length,
        bookmarks: toDisplayBookmarks(filtered),
      });
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load bookmarks:", error);
      if (isRefresh && this.allBookmarks.length > 0) {
        wx.showToast({ title: "刷新收藏失败", icon: "none" });
        return;
      }

      this.setData({
        status: "error",
        errorMessage: "收藏列表加载失败，请点击重试",
      });
    } finally {
      if (isRefresh) {
        wx.stopPullDownRefresh();
      }
    }
  },
});

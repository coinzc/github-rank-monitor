import {
  filterBookmarks,
  repositoryDocId,
  sortBookmarksNewestFirst,
  type EnrichedBookmark,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  loadEnrichedBookmarks,
  removeBookmark,
} from "../../services/bookmark-service";
import { formatCompactNumber, formatUtc8DateTime } from "../../utils/format";

type PageStatus = "loading" | "ready" | "error";

interface DisplayBookmark extends EnrichedBookmark {
  readonly totalStarsLabel: string;
  readonly briefOneLineText: string;
  readonly displaySummary: string;
  readonly hasBrief: boolean;
  readonly metaLine: string;
  readonly bookmarkedAtLabel: string;
}

interface LoadBookmarksOptions {
  readonly forceRefresh: boolean;
  readonly showLoading: boolean;
  readonly stopPullDown: boolean;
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
  allBookmarks: EnrichedBookmark[];
  removingDocIds: Set<string>;
  loadBookmarks(options: LoadBookmarksOptions): Promise<void>;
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
  bookmarks: readonly EnrichedBookmark[],
): DisplayBookmark[] {
  return bookmarks.map((entry) => {
    const totalStarsLabel = formatCompactNumber(entry.totalStars);
    const briefOneLineText =
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "";
    const fallbackDesc =
      typeof entry.description === "string" ? entry.description.trim() : "";
    const metaParts = [
      entry.primaryLanguage ?? "",
      `★ ${totalStarsLabel}`,
    ].filter(Boolean);

    return {
      ...entry,
      totalStarsLabel,
      briefOneLineText,
      displaySummary: briefOneLineText || fallbackDesc,
      hasBrief: Boolean(briefOneLineText),
      metaLine: metaParts.join(" · "),
      bookmarkedAtLabel: formatUtc8DateTime(entry.bookmarkedAt),
    };
  });
}

Page<BookmarksPageData, BookmarksPageCustom>({
  requestSequence: 0,
  allBookmarks: [],
  removingDocIds: new Set<string>(),

  data: {
    status: "loading",
    keyword: "",
    totalCount: 0,
    bookmarks: [],
    errorMessage: "",
  },

  onShow() {
    void this.loadBookmarks({
      forceRefresh: false,
      showLoading: this.allBookmarks.length === 0,
      stopPullDown: false,
    });
  },

  onPullDownRefresh() {
    void this.loadBookmarks({
      forceRefresh: true,
      showLoading: false,
      stopPullDown: true,
    });
  },

  onRetry() {
    void this.loadBookmarks({
      forceRefresh: true,
      showLoading: true,
      stopPullDown: false,
    });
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
    const docId = repositoryDocId(slug);
    if (this.removingDocIds.has(docId)) {
      return;
    }

    const removedEntry = this.allBookmarks.find(
      (entry) => repositoryDocId(entry.slug) === docId,
    );
    if (!removedEntry) {
      return;
    }

    this.removingDocIds.add(docId);
    this.allBookmarks = this.allBookmarks.filter(
      (entry) => repositoryDocId(entry.slug) !== docId,
    );
    this.applyFilter();

    try {
      await removeBookmark(slug);
      wx.showToast({ title: "已取消收藏", icon: "none" });
    } catch (error) {
      console.error("Failed to remove bookmark:", slug, error);
      const stillMissing = !this.allBookmarks.some(
        (entry) => repositoryDocId(entry.slug) === docId,
      );
      if (stillMissing) {
        this.allBookmarks = sortBookmarksNewestFirst([
          ...this.allBookmarks,
          removedEntry,
        ]);
        this.applyFilter();
      }
      wx.showToast({ title: "取消收藏失败，请重试", icon: "none" });
    } finally {
      this.removingDocIds.delete(docId);
    }
  },

  applyFilter() {
    const nextKeyword =
      this.allBookmarks.length === 0 ? "" : this.data.keyword;
    const filtered = filterBookmarks(this.allBookmarks, nextKeyword);
    this.setData({
      keyword: nextKeyword,
      totalCount: this.allBookmarks.length,
      bookmarks: toDisplayBookmarks(filtered),
    });
  },

  async loadBookmarks(options) {
    const requestId = ++this.requestSequence;
    if (options.showLoading) {
      this.setData({ status: "loading", errorMessage: "" });
    }

    try {
      const enriched = await loadEnrichedBookmarks(options.forceRefresh);
      if (requestId !== this.requestSequence) {
        return;
      }

      this.allBookmarks = enriched;
      const nextKeyword = enriched.length === 0 ? "" : this.data.keyword;
      const filtered = filterBookmarks(this.allBookmarks, nextKeyword);
      this.setData({
        status: "ready",
        keyword: nextKeyword,
        totalCount: this.allBookmarks.length,
        bookmarks: toDisplayBookmarks(filtered),
      });
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load bookmarks:", error);
      if (!options.showLoading && this.allBookmarks.length > 0) {
        wx.showToast({ title: "刷新收藏失败", icon: "none" });
        return;
      }

      this.setData({
        status: "error",
        errorMessage: "收藏列表加载失败，请点击重试",
      });
    } finally {
      if (options.stopPullDown) {
        wx.stopPullDownRefresh();
      }
    }
  },
});

import {
  normalizeSearchQuery,
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { searchCollectedRepositories } from "../../services/search-service";
import { formatCompactNumber } from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";

type SearchStatus = "idle" | "loading" | "ready" | "empty" | "error";

const SEARCH_DEBOUNCE_MS = 350;

interface SuggestionGroup {
  readonly code: string;
  readonly label: string;
  readonly tone: "cobalt" | "gold";
  readonly keywords: readonly string[];
}

const SUGGESTION_GROUPS: readonly SuggestionGroup[] = [
  {
    code: "FREQ.01",
    label: "热门语言频段",
    tone: "cobalt",
    keywords: ["TypeScript", "Python", "Rust", "Go", "C++", "Vue"],
  },
  {
    code: "FREQ.02",
    label: "技术方向与场景",
    tone: "gold",
    keywords: ["Agent", "CLI", "终端", "知识库", "自动化", "3D"],
  },
];

interface DisplaySearchResult {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string;
  readonly languageColor: string;
  readonly totalStarsLabel: string;
  readonly description: string;
  readonly briefOneLineText: string;
  readonly displaySummary: string;
  readonly hasBrief: boolean;
  readonly displayTags: readonly string[];
}

interface SearchPageData {
  status: SearchStatus;
  query: string;
  autoFocus: boolean;
  suggestionGroups: readonly SuggestionGroup[];
  results: DisplaySearchResult[];
  hasMore: boolean;
  loadingMore: boolean;
  errorMessage: string;
}

interface SearchPageCustom {
  debounceTimer: ReturnType<typeof setTimeout> | null;
  requestSequence: number;
  currentPage: number;
  activeExecutedQuery: string;
  loadedDocIds: Set<string>;
  clearDebounceTimer(): void;
  resetToIdle(clearQuery: boolean): void;
  scheduleSearch(rawQuery: string): void;
  executeSearch(rawQuery: string, pageIndex: number): Promise<void>;
  onQueryInput(event: WechatMiniprogram.Input): void;
  onConfirmSearch(): void;
  onClearQuery(): void;
  onTapSuggestion(
    event: WechatMiniprogram.TouchEvent<{ keyword?: string }>,
  ): void;
  onLoadMore(): void;
  onRetry(): void;
  onTapResult(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
}

function safeDecodeParam(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function toDisplayResult(repository: Repository): DisplaySearchResult {
  const totalStarsLabel = formatCompactNumber(repository.totalStars);
  const briefOneLineText =
    typeof repository.brief?.oneLinePositioning === "string"
      ? repository.brief.oneLinePositioning.trim()
      : "";
  const fallbackDesc =
    typeof repository.description === "string"
      ? repository.description.trim()
      : "";
  const tags = repository.brief?.technologyTags?.length
    ? repository.brief.technologyTags
    : repository.topics;

  return {
    slug: repository.slug,
    owner: repository.owner,
    name: repository.name,
    primaryLanguage: repository.primaryLanguage ?? "",
    languageColor: getLanguageColor(repository.primaryLanguage),
    totalStarsLabel,
    description: fallbackDesc,
    briefOneLineText,
    displaySummary: briefOneLineText || fallbackDesc,
    hasBrief: Boolean(briefOneLineText),
    displayTags: tags.slice(0, 3),
  };
}

Page<SearchPageData, SearchPageCustom>({
  debounceTimer: null,
  requestSequence: 0,
  currentPage: 0,
  activeExecutedQuery: "",
  loadedDocIds: new Set<string>(),

  data: {
    status: "idle",
    query: "",
    autoFocus: true,
    suggestionGroups: SUGGESTION_GROUPS,
    results: [],
    hasMore: false,
    loadingMore: false,
    errorMessage: "",
  },

  onLoad(options?: Record<string, string | undefined>) {
    this.loadedDocIds = new Set<string>();
    this.activeExecutedQuery = "";
    this.currentPage = 0;

    const initialQuery = safeDecodeParam(options?.q);
    if (initialQuery) {
      this.setData({ query: initialQuery, autoFocus: false });
      void this.executeSearch(initialQuery, 0);
    }
  },

  onUnload() {
    this.clearDebounceTimer();
    this.requestSequence += 1;
    this.loadedDocIds.clear();
  },

  onReachBottom() {
    this.onLoadMore();
  },

  clearDebounceTimer() {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  },

  resetToIdle(clearQuery) {
    this.clearDebounceTimer();
    this.requestSequence += 1;
    this.currentPage = 0;
    this.activeExecutedQuery = "";
    this.loadedDocIds.clear();
    this.setData({
      status: "idle",
      ...(clearQuery ? { query: "" } : {}),
      results: [],
      hasMore: false,
      loadingMore: false,
      errorMessage: "",
    });
  },

  scheduleSearch(rawQuery) {
    this.clearDebounceTimer();
    const parsed = normalizeSearchQuery(rawQuery);
    if (parsed.isEmpty) {
      this.resetToIdle(false);
      return;
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.executeSearch(rawQuery, 0);
    }, SEARCH_DEBOUNCE_MS);
  },

  onQueryInput(event) {
    const query = event.detail.value ?? "";
    this.setData({ query });
    this.scheduleSearch(query);
  },

  onConfirmSearch() {
    this.clearDebounceTimer();
    void this.executeSearch(this.data.query, 0);
  },

  onClearQuery() {
    this.resetToIdle(true);
  },

  onTapSuggestion(event) {
    const keyword = event.currentTarget.dataset.keyword;
    if (!keyword) {
      return;
    }
    this.clearDebounceTimer();
    this.setData({ query: keyword });
    void this.executeSearch(keyword, 0);
  },

  onLoadMore() {
    if (
      this.debounceTimer !== null ||
      this.data.status !== "ready" ||
      !this.data.hasMore ||
      this.data.loadingMore ||
      !this.activeExecutedQuery ||
      this.activeExecutedQuery !== this.data.query
    ) {
      return;
    }
    void this.executeSearch(this.activeExecutedQuery, this.currentPage + 1);
  },

  onRetry() {
    this.clearDebounceTimer();
    void this.executeSearch(this.data.query, 0);
  },

  onTapResult(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}`,
    });
  },

  async executeSearch(rawQuery, pageIndex) {
    const parsed = normalizeSearchQuery(rawQuery);
    if (parsed.isEmpty) {
      this.resetToIdle(true);
      return;
    }

    const requestId = ++this.requestSequence;
    const isInitialPage = pageIndex === 0;

    if (isInitialPage) {
      this.currentPage = 0;
      this.activeExecutedQuery = rawQuery;
      this.loadedDocIds.clear();
      this.setData({
        status: "loading",
        results: [],
        hasMore: false,
        loadingMore: false,
        errorMessage: "",
      });
    } else {
      this.setData({ loadingMore: true });
    }

    try {
      const response = await searchCollectedRepositories(rawQuery, pageIndex);
      if (requestId !== this.requestSequence) {
        return;
      }

      const freshResults: DisplaySearchResult[] = [];
      for (const repository of response.repositories) {
        const docId = repositoryDocId(repository.slug);
        if (this.loadedDocIds.has(docId)) {
          continue;
        }
        this.loadedDocIds.add(docId);
        freshResults.push(toDisplayResult(repository));
      }

      const combined = isInitialPage
        ? freshResults
        : [...this.data.results, ...freshResults];
      this.currentPage = pageIndex;

      if (combined.length === 0) {
        this.setData({
          status: "empty",
          results: [],
          hasMore: false,
          loadingMore: false,
        });
        return;
      }

      this.setData({
        status: "ready",
        results: combined,
        hasMore: response.hasMore,
        loadingMore: false,
      });
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Repository search failed:", rawQuery, pageIndex, error);
      if (!isInitialPage) {
        this.setData({ loadingMore: false });
        wx.showToast({ title: "加载更多失败，请重试", icon: "none" });
        return;
      }

      this.setData({
        status: "error",
        results: [],
        hasMore: false,
        loadingMore: false,
        errorMessage: "搜索请求失败，请点击重试",
      });
    }
  },

  onShareAppMessage() {
    const query = this.data.query.trim();
    if (query) {
      return {
        title: `星标雷达 · 搜索「${query}」`,
        path: `/pages/search/index?q=${encodeURIComponent(query)}`,
      };
    }
    return {
      title: "星标雷达 · 发现热门开源仓库",
      path: "/pages/board/index",
    };
  },
});

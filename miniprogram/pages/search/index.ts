import {
  normalizeSearchQuery,
  repositoryDocId,
  type Repository,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import { searchCollectedRepositories } from "../../services/search-service";
import { formatCompactNumber } from "../../utils/format";

type SearchStatus = "idle" | "loading" | "ready" | "empty" | "error";

const SEARCH_DEBOUNCE_MS = 350;
const SUGGESTED_KEYWORDS: readonly string[] = [
  "TypeScript",
  "Python",
  "Rust",
  "Go",
  "Agent",
  "CLI",
];

interface DisplaySearchResult {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly primaryLanguage: string;
  readonly totalStarsLabel: string;
  readonly description: string;
  readonly briefOneLineText: string;
  readonly displayTags: readonly string[];
}

interface SearchPageData {
  status: SearchStatus;
  query: string;
  suggestions: readonly string[];
  results: DisplaySearchResult[];
  hasMore: boolean;
  loadingMore: boolean;
  errorMessage: string;
}

interface SearchPageCustom {
  debounceTimer: ReturnType<typeof setTimeout> | null;
  requestSequence: number;
  currentPage: number;
  loadedDocIds: Set<string>;
  clearDebounceTimer(): void;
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

function toDisplayResult(repository: Repository): DisplaySearchResult {
  const briefOneLineText =
    typeof repository.brief?.oneLinePositioning === "string"
      ? repository.brief.oneLinePositioning.trim()
      : "";
  const tags = repository.brief?.technologyTags?.length
    ? repository.brief.technologyTags
    : repository.topics;

  return {
    slug: repository.slug,
    owner: repository.owner,
    name: repository.name,
    primaryLanguage: repository.primaryLanguage ?? "",
    totalStarsLabel: formatCompactNumber(repository.totalStars),
    description: repository.description ?? "",
    briefOneLineText,
    displayTags: tags.slice(0, 3),
  };
}

Page<SearchPageData, SearchPageCustom>({
  debounceTimer: null,
  requestSequence: 0,
  currentPage: 0,
  loadedDocIds: new Set<string>(),

  data: {
    status: "idle",
    query: "",
    suggestions: SUGGESTED_KEYWORDS,
    results: [],
    hasMore: false,
    loadingMore: false,
    errorMessage: "",
  },

  onUnload() {
    this.clearDebounceTimer();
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

  scheduleSearch(rawQuery) {
    this.clearDebounceTimer();
    const parsed = normalizeSearchQuery(rawQuery);
    if (parsed.isEmpty) {
      this.requestSequence += 1;
      this.currentPage = 0;
      this.loadedDocIds.clear();
      this.setData({
        status: "idle",
        results: [],
        hasMore: false,
        loadingMore: false,
        errorMessage: "",
      });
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
    this.clearDebounceTimer();
    this.requestSequence += 1;
    this.currentPage = 0;
    this.loadedDocIds.clear();
    this.setData({
      status: "idle",
      query: "",
      results: [],
      hasMore: false,
      loadingMore: false,
      errorMessage: "",
    });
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
      this.data.status !== "ready" ||
      !this.data.hasMore ||
      this.data.loadingMore
    ) {
      return;
    }
    void this.executeSearch(this.data.query, this.currentPage + 1);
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
      this.onClearQuery();
      return;
    }

    const requestId = ++this.requestSequence;
    const isInitialPage = pageIndex === 0;

    if (isInitialPage) {
      this.currentPage = 0;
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
});

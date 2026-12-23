import {
  BOOKMARK_SHELF_DEFINITIONS,
  DEFAULT_BOOKMARK_SHELF,
  isBookmarkShelf,
  type BookmarkShelf,
} from "@github-rank-monitor/shared";

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    repositorySlug: {
      type: String,
      value: "",
    },
    currentShelf: {
      type: String,
      value: DEFAULT_BOOKMARK_SHELF,
    },
  },

  data: {
    shelves: BOOKMARK_SHELF_DEFINITIONS,
  },

  methods: {
    noop() {
      // Absorb backdrop touchmove / panel tap propagation
    },

    onClose() {
      this.triggerEvent("close");
    },

    onSelectShelf(
      event: WechatMiniprogram.TouchEvent<{ shelf?: BookmarkShelf }>,
    ) {
      const shelf = event.currentTarget.dataset.shelf;
      if (!isBookmarkShelf(shelf)) {
        return;
      }
      this.triggerEvent("select", { shelf });
    },
  },
});

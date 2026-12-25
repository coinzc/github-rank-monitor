import {
  isLanguageScope,
  orderLanguageScopes,
  type LanguageScope,
  type LanguageScopeDefinition,
} from "@github-rank-monitor/shared";
import { getLanguageColor } from "../../utils/language-colors";

type LanguageSheetItem = LanguageScopeDefinition & {
  readonly dotColor: string;
  readonly isPinned: boolean;
};

function buildLanguageSheetItems(
  pinnedScopes: readonly LanguageScope[],
): LanguageSheetItem[] {
  const pinnedSet = new Set<LanguageScope>(pinnedScopes);
  return orderLanguageScopes(pinnedScopes).map((definition) => ({
    ...definition,
    dotColor: getLanguageColor(definition.scope),
    isPinned: definition.scope !== "all" && pinnedSet.has(definition.scope),
  }));
}

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false,
    },
    activeScope: {
      type: String,
      value: "all",
    },
    pinnedScopes: {
      type: Array,
      value: [] as LanguageScope[],
      observer(nextPinned: LanguageScope[]) {
        const normalized = Array.isArray(nextPinned)
          ? nextPinned.filter(isLanguageScope)
          : [];
        this.setData({
          items: buildLanguageSheetItems(normalized),
        });
      },
    },
  },

  data: {
    items: buildLanguageSheetItems([]),
  },

  lifetimes: {
    attached() {
      const rawPinned = this.properties.pinnedScopes as unknown;
      const normalized = Array.isArray(rawPinned)
        ? rawPinned.filter(isLanguageScope)
        : [];
      this.setData({
        items: buildLanguageSheetItems(normalized),
      });
    },
  },

  methods: {
    noop() {
      // Prevent touchmove / tap bubbling behind modal drawer
    },

    onClose() {
      this.triggerEvent("close");
    },

    onSelectScope(
      event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
    ) {
      const scope = event.currentTarget.dataset.scope;
      if (!isLanguageScope(scope)) {
        return;
      }
      this.triggerEvent("select", { scope });
    },

    onManagePinned() {
      this.triggerEvent("manage");
    },
  },
});

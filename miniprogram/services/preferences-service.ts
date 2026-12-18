import {
  COLLECTIONS,
  normalizePinnedLanguageScopes,
  type LanguageScope,
  type ReaderPreferences,
} from "@github-rank-monitor/shared";

interface StoredPreferencesDoc extends ReaderPreferences {
  readonly _id?: string;
}

let cachedDocId: string | null = null;
let hydratedPinnedScopes: LanguageScope[] | null = null;
let confirmedLocalPinnedScopes: LanguageScope[] | null = null;
let pendingPinnedScopes: LanguageScope[] | null = null;
let hasHydrated = false;
let inFlightHydration: Promise<LanguageScope[]> | null = null;
let inFlightSave: Promise<unknown> = Promise.resolve();
let hydrationSequence = 0;
let saveSequence = 0;

function resolveEffectivePinnedScopes(): LanguageScope[] {
  if (pendingPinnedScopes !== null) {
    return [...pendingPinnedScopes];
  }
  if (confirmedLocalPinnedScopes !== null) {
    return [...confirmedLocalPinnedScopes];
  }
  if (hydratedPinnedScopes !== null) {
    return [...hydratedPinnedScopes];
  }
  return normalizePinnedLanguageScopes(undefined);
}

async function fetchStoredPreferencesDoc(): Promise<StoredPreferencesDoc | null> {
  const db = wx.cloud.database();
  const response = await db
    .collection(COLLECTIONS.READER_PREFERENCES)
    .orderBy("updatedAt", "desc")
    .limit(1)
    .get();
  const docs = response.data as unknown as StoredPreferencesDoc[];
  return docs[0] ?? null;
}

export function isPreferencesHydrated(): boolean {
  return hasHydrated;
}

export function getCachedPinnedLanguageScopes(): LanguageScope[] {
  return resolveEffectivePinnedScopes();
}

export async function ensurePreferencesHydrated(): Promise<LanguageScope[]> {
  if (hasHydrated) {
    return resolveEffectivePinnedScopes();
  }

  if (inFlightHydration) {
    return inFlightHydration;
  }

  const requestId = ++hydrationSequence;
  const request = fetchStoredPreferencesDoc()
    .then((doc) => {
      if (requestId === hydrationSequence) {
        if (doc?._id && !cachedDocId) {
          cachedDocId = doc._id;
        }
        hydratedPinnedScopes = doc
          ? normalizePinnedLanguageScopes(doc.pinnedLanguageScopes)
          : normalizePinnedLanguageScopes(undefined);
        hasHydrated = true;
      }
      return resolveEffectivePinnedScopes();
    })
    .finally(() => {
      if (inFlightHydration === request) {
        inFlightHydration = null;
      }
    });

  inFlightHydration = request;
  return request;
}

export function hydratePreferencesSilently(): void {
  void ensurePreferencesHydrated().catch((error) => {
    console.warn("Silent preferences hydration failed:", error);
  });
}

export async function savePinnedLanguageScopes(
  pinnedScopes: readonly LanguageScope[],
): Promise<LanguageScope[]> {
  const normalized = normalizePinnedLanguageScopes(pinnedScopes);
  const mySaveSequence = ++saveSequence;
  pendingPinnedScopes = normalized;

  const writePromise = inFlightSave
    .catch(() => undefined)
    .then(async () => {
      const db = wx.cloud.database();
      const updatedAt = new Date().toISOString();
      const payload: ReaderPreferences = {
        pinnedLanguageScopes: normalized,
        updatedAt,
      };

      let targetDocId = cachedDocId;
      if (!targetDocId) {
        const existingDoc = await fetchStoredPreferencesDoc();
        targetDocId = existingDoc?._id ?? null;
      }

      if (targetDocId) {
        await db
          .collection(COLLECTIONS.READER_PREFERENCES)
          .doc(targetDocId)
          .update({ data: payload });
        cachedDocId = targetDocId;
      } else {
        const addResult = (await db
          .collection(COLLECTIONS.READER_PREFERENCES)
          .add({ data: payload })) as unknown as { _id?: string };
        if (typeof addResult?._id === "string" && addResult._id.length > 0) {
          cachedDocId = addResult._id;
        }
      }

      confirmedLocalPinnedScopes = normalized;
      if (mySaveSequence === saveSequence) {
        pendingPinnedScopes = null;
      }
      return [...normalized];
    })
    .catch((error) => {
      if (mySaveSequence === saveSequence) {
        pendingPinnedScopes = null;
      }
      throw error;
    });

  inFlightSave = writePromise;
  return writePromise;
}

import { isBoardSortMode, type BoardSortMode } from "./board-projection";
import {
  DAILY_ALL_BOARD,
  PERIODS,
  isLanguageScope,
  type LanguageScope,
  type Period,
} from "./index";
import { isValidDateKey, type DateKey } from "./utc8-calendar";

function safeDecodeRouteParam(raw: string | undefined): string {
  if (typeof raw !== "string" || raw.length === 0) {
    return "";
  }
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export interface BoardShareState {
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly sortMode: BoardSortMode;
  readonly selectedDate: DateKey | "";
}

export interface ParsedBoardRouteParams extends BoardShareState {
  readonly hasExplicitScope: boolean;
}

export function serializeBoardShareQuery(state: BoardShareState): string {
  const parts: string[] = [
    `period=${encodeURIComponent(state.period)}`,
    `scope=${encodeURIComponent(state.languageScope)}`,
    `sort=${encodeURIComponent(state.sortMode)}`,
  ];
  if (state.selectedDate && isValidDateKey(state.selectedDate)) {
    parts.push(`date=${encodeURIComponent(state.selectedDate)}`);
  }
  return parts.join("&");
}

export function parseBoardRouteParams(
  options: Record<string, string | undefined> | undefined,
  todayDateKey: DateKey,
): ParsedBoardRouteParams {
  const requestedPeriod = safeDecodeRouteParam(options?.period);
  const requestedScope = safeDecodeRouteParam(options?.scope);
  const requestedSort = safeDecodeRouteParam(options?.sort);
  const requestedDate = safeDecodeRouteParam(options?.date);

  const period: Period =
    requestedPeriod && (PERIODS as readonly string[]).includes(requestedPeriod)
      ? (requestedPeriod as Period)
      : DAILY_ALL_BOARD.period;
  const hasExplicitScope = isLanguageScope(requestedScope);
  const languageScope: LanguageScope = hasExplicitScope
    ? requestedScope
    : DAILY_ALL_BOARD.languageScope;
  const sortMode: BoardSortMode = isBoardSortMode(requestedSort)
    ? requestedSort
    : "official";
  const selectedDate: DateKey | "" =
    isValidDateKey(requestedDate) && requestedDate < todayDateKey
      ? requestedDate
      : "";

  return {
    period,
    languageScope,
    sortMode,
    selectedDate,
    hasExplicitScope,
  };
}

export interface AdjacentArchiveDates {
  readonly previousDate: DateKey | null;
  readonly nextDate: DateKey | null;
}

export function resolveAdjacentArchiveDates(
  availableDatesDesc: readonly DateKey[],
  selectedDate: DateKey | "",
): AdjacentArchiveDates {
  if (!selectedDate || availableDatesDesc.length === 0) {
    return { previousDate: null, nextDate: null };
  }

  let previousDate: DateKey | null = null;
  let nextDate: DateKey | null = null;

  for (const candidate of availableDatesDesc) {
    if (candidate > selectedDate) {
      if (nextDate === null || candidate < nextDate) {
        nextDate = candidate;
      }
    } else if (candidate < selectedDate) {
      if (previousDate === null || candidate > previousDate) {
        previousDate = candidate;
      }
    }
  }

  return { previousDate, nextDate };
}

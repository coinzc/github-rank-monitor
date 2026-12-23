import type { Period } from "./index";

export type DateKey = `${string}-${string}-${string}`;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UTC8_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidDateKey(value: string): value is DateKey {
  if (!DATE_KEY_PATTERN.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number.parseInt(yearStr!, 10);
  const month = Number.parseInt(monthStr!, 10);
  const day = Number.parseInt(dayStr!, 10);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatUtcDateKey(date: Date): DateKey {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}` as DateKey;
}

function parseDateKeyToUtcMidnight(dateKey: DateKey): Date {
  const parts = dateKey
    .split("-")
    .map((segment) => Number.parseInt(segment, 10));
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function getUtc8IsoWeekKey(dateKey: DateKey): string {
  const date = parseDateKeyToUtcMidnight(dateKey);
  const dayOfWeek = date.getUTCDay() || 7;
  const thursday = new Date(date.getTime() + (4 - dayOfWeek) * DAY_MS);
  const isoYear = thursday.getUTCFullYear();
  const jan1 = new Date(Date.UTC(isoYear, 0, 1));
  const weekNumber = Math.ceil(
    ((thursday.getTime() - jan1.getTime()) / DAY_MS + 1) / 7,
  );
  return `${isoYear}-W${pad2(weekNumber)}`;
}

function getUtc8MonthKey(dateKey: DateKey): string {
  return dateKey.slice(0, 7);
}

export function toUtc8DateKey(date: Date): DateKey {
  return formatUtcDateKey(new Date(date.getTime() + UTC8_OFFSET_MS));
}

export function shiftUtc8DateKey(dateKey: DateKey, deltaDays: number): DateKey {
  const midnight = parseDateKeyToUtcMidnight(dateKey);
  return formatUtcDateKey(new Date(midnight.getTime() + deltaDays * DAY_MS));
}

export function diffUtc8DateKeys(earlier: DateKey, later: DateKey): number {
  const earlierMs = parseDateKeyToUtcMidnight(earlier).getTime();
  const laterMs = parseDateKeyToUtcMidnight(later).getTime();
  return Math.round((laterMs - earlierMs) / DAY_MS);
}

export function getPeriodBucketKey(period: Period, dateKey: DateKey): string {
  switch (period) {
    case "daily":
      return dateKey;
    case "weekly":
      return getUtc8IsoWeekKey(dateKey);
    case "monthly":
      return getUtc8MonthKey(dateKey);
  }
}

export interface DateKeyRange {
  readonly startDateKey: DateKey;
  readonly endDateKey: DateKey;
}

export function getBaselineDateRange(
  period: Period,
  dateKey: DateKey,
): DateKeyRange {
  switch (period) {
    case "daily": {
      const previousDay = shiftUtc8DateKey(dateKey, -1);
      return { startDateKey: previousDay, endDateKey: previousDay };
    }
    case "weekly": {
      const date = parseDateKeyToUtcMidnight(dateKey);
      const dayOfWeek = date.getUTCDay() || 7;
      const thisWeekMonday = shiftUtc8DateKey(dateKey, -(dayOfWeek - 1));
      const prevWeekEnd = shiftUtc8DateKey(thisWeekMonday, -1);
      const prevWeekStart = shiftUtc8DateKey(prevWeekEnd, -6);
      return { startDateKey: prevWeekStart, endDateKey: prevWeekEnd };
    }
    case "monthly": {
      const date = parseDateKeyToUtcMidnight(dateKey);
      const year = date.getUTCFullYear();
      const month = date.getUTCMonth();
      const prevMonthEndDate = new Date(Date.UTC(year, month, 0));
      const prevMonthStartDate = new Date(
        Date.UTC(
          prevMonthEndDate.getUTCFullYear(),
          prevMonthEndDate.getUTCMonth(),
          1,
        ),
      );
      return {
        startDateKey: formatUtcDateKey(prevMonthStartDate),
        endDateKey: formatUtcDateKey(prevMonthEndDate),
      };
    }
  }
}

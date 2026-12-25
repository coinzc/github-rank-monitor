import {
  NEWBORN_REPOSITORY_MAX_AGE_DAYS,
  computeRepositoryAgeDays,
  diffUtc8DateKeys,
  formatGrowthPercentage,
  normalizeIsoTimestamp,
  type DateKey,
} from "@github-rank-monitor/shared";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export function formatCompactNumber(count: number): string {
  if (!Number.isFinite(count) || count <= 0) {
    return "0";
  }

  if (count >= 999_500) {
    const millions = Math.round((count / 1_000_000) * 10) / 10;
    return millions % 1 === 0 ? `${millions}M` : `${millions.toFixed(1)}M`;
  }

  if (count >= 99_950) {
    return `${Math.round(count / 1000)}k`;
  }

  if (count >= 1000) {
    const thousands = Math.round((count / 1000) * 10) / 10;
    if (thousands >= 100) {
      return `${Math.round(thousands)}k`;
    }
    return thousands % 1 === 0 ? `${thousands}k` : `${thousands.toFixed(1)}k`;
  }

  return String(Math.round(count));
}

export function formatGainCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) {
    return "0";
  }
  if (count >= 10_000) {
    return formatCompactNumber(count);
  }
  return Math.round(count).toLocaleString("en-US");
}

export function formatExactNumber(count: number): string {
  if (!Number.isFinite(count) || count <= 0) {
    return "0";
  }
  return Math.round(count).toLocaleString("en-US");
}

export function formatSurgeRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return "+0%";
  }
  return formatGrowthPercentage(ratio * 100) || "+0%";
}

function toUtc8Date(isoTimestamp: string | null | undefined): Date | null {
  const normalized = normalizeIsoTimestamp(isoTimestamp);
  if (!normalized) {
    return null;
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Date(date.getTime() + 8 * MS_PER_HOUR);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatUtc8DateTime(isoTimestamp: string): string {
  const utc8 = toUtc8Date(isoTimestamp);
  if (!utc8) {
    return "";
  }
  return `${pad2(utc8.getUTCMonth() + 1)}-${pad2(utc8.getUTCDate())} ${pad2(utc8.getUTCHours())}:${pad2(utc8.getUTCMinutes())}`;
}

export function formatUtc8MonthDay(
  isoTimestamp: string | null | undefined,
): string {
  const utc8 = toUtc8Date(isoTimestamp);
  if (!utc8) {
    return "";
  }
  return `${pad2(utc8.getUTCMonth() + 1)}-${pad2(utc8.getUTCDate())}`;
}

export interface ArchiveDateMeta {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly dayLabel: string;
  readonly subLabel: string;
}

export function formatArchiveDateMeta(
  dateKey: DateKey,
  todayDateKey: DateKey,
): ArchiveDateMeta {
  const parts = dateKey.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);

  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return {
      monthKey: dateKey.slice(0, 7),
      monthLabel: dateKey.slice(0, 7),
      dayLabel: dateKey,
      subLabel: "",
    };
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const weekday = WEEKDAY_LABELS[utcDate.getUTCDay()] ?? "";
  const diffDays = diffUtc8DateKeys(dateKey, todayDateKey);
  let relativeLabel = weekday;
  if (diffDays === 1) {
    relativeLabel = `昨天 · ${weekday}`;
  } else if (diffDays === 2) {
    relativeLabel = `前天 · ${weekday}`;
  }

  return {
    monthKey: `${year}-${pad2(month)}`,
    monthLabel: `${year} 年 ${month} 月`,
    dayLabel: `${pad2(month)}-${pad2(day)}`,
    subLabel: relativeLabel,
  };
}

export function formatRepositoryAgePill(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): { readonly label: string; readonly isNewborn: boolean } {
  const ageDays = computeRepositoryAgeDays(createdAt, referenceTime);
  if (ageDays === null) {
    return { label: "", isNewborn: false };
  }
  if (ageDays <= NEWBORN_REPOSITORY_MAX_AGE_DAYS) {
    return { label: `建仓 ${ageDays} 天`, isNewborn: true };
  }
  if (ageDays < 60) {
    return { label: `建仓 ${ageDays} 天`, isNewborn: false };
  }
  if (ageDays < 365) {
    return {
      label: `建仓 ${Math.min(11, Math.floor(ageDays / 30))} 个月`,
      isNewborn: false,
    };
  }
  return { label: `建仓 ${Math.floor(ageDays / 365)} 年`, isNewborn: false };
}

export function formatNewbornBadge(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): string {
  const pill = formatRepositoryAgePill(createdAt, referenceTime);
  return pill.isNewborn ? pill.label : "";
}

export function formatPushFreshness(
  pushedAt: string | null | undefined,
  referenceTime: Date | string,
): string {
  const normalizedPushedAt = normalizeIsoTimestamp(pushedAt);
  if (!normalizedPushedAt) {
    return "";
  }
  const pushedMs = Date.parse(normalizedPushedAt);
  const referenceMs =
    referenceTime instanceof Date
      ? referenceTime.getTime()
      : Date.parse(referenceTime);
  if (Number.isNaN(pushedMs) || Number.isNaN(referenceMs)) {
    return "";
  }

  const diffMs = referenceMs - pushedMs;
  if (diffMs < -15 * MS_PER_MINUTE) {
    return "";
  }
  if (diffMs < MS_PER_HOUR) {
    return "刚刚推送";
  }
  if (diffMs < MS_PER_DAY) {
    return `${Math.floor(diffMs / MS_PER_HOUR)} 小时前推送`;
  }
  const days = Math.floor(diffMs / MS_PER_DAY);
  if (days < 30) {
    return `${days} 天前推送`;
  }
  if (days < 365) {
    return `${Math.min(11, Math.floor(days / 30))} 个月前推送`;
  }
  return `${Math.floor(days / 365)} 年前推送`;
}

export function formatHomepageDisplay(homepage: string): string {
  return homepage.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

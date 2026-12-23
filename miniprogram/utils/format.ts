import {
  NEWBORN_REPOSITORY_MAX_AGE_DAYS,
  computeRepositoryAgeDays,
  normalizeIsoTimestamp,
} from "@github-rank-monitor/shared";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export function formatCompactNumber(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(1)}k`;
  }
  return String(count);
}

export function formatGainCount(count: number): string {
  return count.toLocaleString("en-US");
}

export function formatSurgeRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return "+0%";
  }
  const pct = ratio * 100;
  if (pct < 0.1) {
    return "<0.1%";
  }
  if (pct < 9.95) {
    return `+${pct.toFixed(1)}%`;
  }
  return `+${Math.round(pct).toLocaleString("en-US")}%`;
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

export function formatRepositoryAgePill(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): { readonly label: string; readonly isNewborn: boolean } {
  const ageDays = computeRepositoryAgeDays(createdAt, referenceTime);
  if (ageDays === null) {
    return { label: "", isNewborn: false };
  }
  if (ageDays <= NEWBORN_REPOSITORY_MAX_AGE_DAYS) {
    return { label: `✦ 建仓 ${ageDays} 天`, isNewborn: true };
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

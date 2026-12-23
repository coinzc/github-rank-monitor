import {
  computeRepositoryAgeDays,
  isNewbornRepository,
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

export function formatUtc8DateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const utc8 = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(utc8.getUTCMonth() + 1)}-${pad(utc8.getUTCDate())} ${pad(utc8.getUTCHours())}:${pad(utc8.getUTCMinutes())}`;
}

export function formatNewbornBadge(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): string {
  if (!isNewbornRepository(createdAt, referenceTime)) {
    return "";
  }
  const ageDays = computeRepositoryAgeDays(createdAt, referenceTime);
  if (ageDays === null) {
    return "";
  }
  return `✦ 建仓 ${ageDays} 天`;
}

export function formatRepositoryAgePill(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): { readonly label: string; readonly isNewborn: boolean } {
  const ageDays = computeRepositoryAgeDays(createdAt, referenceTime);
  if (ageDays === null) {
    return { label: "", isNewborn: false };
  }
  if (isNewbornRepository(createdAt, referenceTime)) {
    return { label: `✦ 建仓 ${ageDays} 天`, isNewborn: true };
  }
  if (ageDays < 60) {
    return { label: `建仓 ${ageDays} 天`, isNewborn: false };
  }
  if (ageDays < 365) {
    return { label: `建仓 ${Math.floor(ageDays / 30)} 个月`, isNewborn: false };
  }
  return { label: `建仓 ${Math.floor(ageDays / 365)} 年`, isNewborn: false };
}

export function formatPushFreshness(
  pushedAt: string | null | undefined,
  referenceTime: Date | string,
): string {
  if (typeof pushedAt !== "string") {
    return "";
  }
  const trimmed = pushedAt.trim();
  if (!trimmed) {
    return "";
  }
  const pushedMs = Date.parse(trimmed);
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
    return `${Math.floor(days / 30)} 个月前推送`;
  }
  return `${Math.floor(days / 365)} 年前推送`;
}

export function formatHomepageDisplay(homepage: string): string {
  return homepage.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

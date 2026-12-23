export const NEWBORN_REPOSITORY_MAX_AGE_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseReferenceTimeMs(referenceTime: Date | string): number {
  if (referenceTime instanceof Date) {
    return referenceTime.getTime();
  }
  return Date.parse(referenceTime);
}

export function computeRepositoryAgeDays(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): number | null {
  if (typeof createdAt !== "string") {
    return null;
  }
  const trimmed = createdAt.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const createdMs = Date.parse(trimmed);
  const referenceMs = parseReferenceTimeMs(referenceTime);
  if (Number.isNaN(createdMs) || Number.isNaN(referenceMs)) {
    return null;
  }

  const elapsedMs = referenceMs - createdMs;
  if (elapsedMs < 0) {
    return null;
  }

  return Math.max(1, Math.floor(elapsedMs / MS_PER_DAY));
}

export function isNewbornRepository(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
  maxAgeDays: number = NEWBORN_REPOSITORY_MAX_AGE_DAYS,
): boolean {
  const ageDays = computeRepositoryAgeDays(createdAt, referenceTime);
  return ageDays !== null && ageDays >= 0 && ageDays <= maxAgeDays;
}

const HTTP_URL_PATTERN = /^https?:\/\/([^/?#]+)(?:[/?#].*)?$/i;
const WHITESPACE_OR_CONTROL_PATTERN = /[\s\u0000-\u001f\u007f]/;

export function sanitizeHomepageUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || WHITESPACE_OR_CONTROL_PATTERN.test(trimmed)) {
    return null;
  }

  const match = HTTP_URL_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }

  const authority = match[1];
  if (!authority || authority.includes("@")) {
    return null;
  }

  const host = authority.replace(/:\d+$/, "");
  if (
    host.length === 0 ||
    host.startsWith(".") ||
    host.endsWith(".") ||
    host.includes("..")
  ) {
    return null;
  }

  return trimmed;
}

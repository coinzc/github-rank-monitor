export const NEWBORN_REPOSITORY_MAX_AGE_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const HTTP_URL_PATTERN = /^https?:\/\/([^/?#]+)(?:[/?#].*)?$/i;
const FORBIDDEN_URL_CHARS = /[\s\u0000-\u001f\u007f\\<>"`]/;
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const IPV6_AUTHORITY_PATTERN = /^\[([0-9a-f:]+)\](?::(\d+))?$/i;
const HOST_PORT_AUTHORITY_PATTERN = /^([^:]+)(?::(\d+))?$/;

function parseReferenceTimeMs(referenceTime: Date | string): number {
  if (referenceTime instanceof Date) {
    return referenceTime.getTime();
  }
  return Date.parse(referenceTime);
}

export function normalizeIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || Number.isNaN(Date.parse(trimmed))) {
    return null;
  }
  return trimmed;
}

export function isTimestampAtOrAfterWatermark(
  candidateTimestamp: string | null | undefined,
  watermarkTimestamp: string | null | undefined,
): boolean {
  if (!candidateTimestamp || !watermarkTimestamp) {
    return false;
  }
  const candidateMs = Date.parse(candidateTimestamp);
  const watermarkMs = Date.parse(watermarkTimestamp);
  if (Number.isNaN(candidateMs) || Number.isNaN(watermarkMs)) {
    return false;
  }
  return candidateMs >= watermarkMs;
}

export function computeRepositoryAgeDays(
  createdAt: string | null | undefined,
  referenceTime: Date | string,
): number | null {
  const normalizedCreatedAt = normalizeIsoTimestamp(createdAt);
  if (!normalizedCreatedAt) {
    return null;
  }

  const createdMs = Date.parse(normalizedCreatedAt);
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
): boolean {
  const ageDays = computeRepositoryAgeDays(createdAt, referenceTime);
  return (
    ageDays !== null &&
    ageDays >= 0 &&
    ageDays <= NEWBORN_REPOSITORY_MAX_AGE_DAYS
  );
}

function isValidPort(portText: string | undefined): boolean {
  if (portText === undefined) {
    return true;
  }
  const port = Number(portText);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function sanitizeHomepageUrl(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || FORBIDDEN_URL_CHARS.test(trimmed)) {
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

  const ipv6Match = IPV6_AUTHORITY_PATTERN.exec(authority);
  if (ipv6Match) {
    return isValidPort(ipv6Match[2]) ? trimmed : null;
  }

  const hostPortMatch = HOST_PORT_AUTHORITY_PATTERN.exec(authority);
  if (!hostPortMatch) {
    return null;
  }

  const host = hostPortMatch[1];
  const portText = hostPortMatch[2];
  if (!host || !HOSTNAME_PATTERN.test(host) || !isValidPort(portText)) {
    return null;
  }

  return trimmed;
}

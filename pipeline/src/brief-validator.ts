import type { GeneratedBriefPayload } from "./ports.js";

function normalizeNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string") {
    throw new Error(`Brief field "${fieldName}" must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`Brief field "${fieldName}" must not be empty`);
  }
  return trimmed;
}

function normalizeStringArray(
  value: unknown,
  fieldName: string,
  minItems: number,
  maxItems: number,
): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`Brief field "${fieldName}" must be an array`);
  }

  const normalized = value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (normalized.length !== value.length) {
    throw new Error(
      `Brief field "${fieldName}" must contain only non-empty strings`,
    );
  }
  if (normalized.length < minItems || normalized.length > maxItems) {
    throw new Error(
      `Brief field "${fieldName}" must contain ${minItems}-${maxItems} items (got ${normalized.length})`,
    );
  }

  return normalized;
}

export function validateBriefPayload(raw: unknown): GeneratedBriefPayload {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Brief payload must be a JSON object");
  }

  const candidate = raw as Record<string, unknown>;
  return {
    oneLinePositioning: normalizeNonEmptyString(
      candidate.oneLinePositioning,
      "oneLinePositioning",
    ),
    coreHighlights: normalizeStringArray(
      candidate.coreHighlights,
      "coreHighlights",
      2,
      4,
    ),
    typicalUseCases: normalizeStringArray(
      candidate.typicalUseCases,
      "typicalUseCases",
      1,
      4,
    ),
    technologyTags: normalizeStringArray(
      candidate.technologyTags,
      "technologyTags",
      1,
      6,
    ),
  };
}

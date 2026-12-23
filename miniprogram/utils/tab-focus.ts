import type { LanguageScope, Period } from "@github-rank-monitor/shared";

export interface BoardTabTarget {
  readonly period: Period;
  readonly languageScope: LanguageScope;
}

let pendingMePinnedLanguageScopesFocus = false;
let pendingBoardTabTarget: BoardTabTarget | null = null;

export function requestMePinnedLanguageScopesFocus(): void {
  pendingMePinnedLanguageScopesFocus = true;
}

export function clearMePinnedLanguageScopesFocus(): void {
  pendingMePinnedLanguageScopesFocus = false;
}

export function consumeMePinnedLanguageScopesFocus(): boolean {
  if (!pendingMePinnedLanguageScopesFocus) {
    return false;
  }
  pendingMePinnedLanguageScopesFocus = false;
  return true;
}

export function requestBoardTabTarget(target: BoardTabTarget): void {
  pendingBoardTabTarget = target;
}

export function clearBoardTabTarget(): void {
  pendingBoardTabTarget = null;
}

export function consumeBoardTabTarget(): BoardTabTarget | null {
  const target = pendingBoardTabTarget;
  pendingBoardTabTarget = null;
  return target;
}

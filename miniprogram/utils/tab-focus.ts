let pendingMePinnedLanguageScopesFocus = false;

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

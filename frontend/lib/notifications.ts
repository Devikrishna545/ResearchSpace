import type { AuthStatus } from "./api";

export type LegacyWarning = NonNullable<AuthStatus["legacy_warning"]>;

export function legacyNoticeKey(warning: LegacyWarning): string {
  return JSON.stringify([warning.foreign_key_violations, warning.comparison_orphans, warning.message]);
}

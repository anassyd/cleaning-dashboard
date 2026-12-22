import type { ChecklistItem } from '@cpm/shared';
import type { ErrorDetail } from './app-error.js';

/** Published checklist templates: version → allowed keys (D-37). */
export type TemplateKeys = ReadonlyMap<number, ReadonlySet<string>>;

/**
 * Checks a scan's checklist against the template version the staff member used (D-37, Q-37).
 * A scan is never forced to match the CURRENT template, so a template change can't reject scans
 * that were queued offline before it.
 *  - With a declared version: that version must exist and every key must be in it.
 *  - Without one (older clients): every key must exist in some published version.
 *  - Keys must not repeat.
 * The database repeats the same check (record_scan), so the API can't be bypassed.
 */
export function checklistIssues(
  checklist: readonly ChecklistItem[] | undefined,
  version: number | undefined,
  templates: TemplateKeys,
): ErrorDetail[] {
  const issues: ErrorDetail[] = [];
  let allowed: ReadonlySet<string>;

  if (version !== undefined) {
    const keys = templates.get(version);
    if (!keys) return [{ path: 'checklistVersion', message: `Unknown checklist version ${version}` }];
    allowed = keys;
  } else {
    allowed = new Set([...templates.values()].flatMap((keys) => [...keys]));
  }

  const seen = new Set<string>();
  (checklist ?? []).forEach((entry, position) => {
    if (!allowed.has(entry.key)) {
      issues.push({
        path: `checklist.${position}.key`,
        message:
          version === undefined
            ? `Unknown checklist item "${entry.key}"`
            : `Checklist item "${entry.key}" is not in version ${version}`,
      });
    }
    if (seen.has(entry.key)) issues.push({ path: `checklist.${position}.key`, message: `Checklist item "${entry.key}" repeats` });
    seen.add(entry.key);
  });
  return issues;
}

import type { Key } from '@/i18n/dict';

// The plain rules behind reporting, blocking and a closed conversation, kept apart from the
// screens so they can be tested (src/__tests__/safetyRules.test.ts). No network here.

// ------------------------------------------------------------------ report reasons

// The seven reasons (126_reports.sql report_reasons()), in the sister app's order. value is
// what the server stores, letter for letter; key is what the screen says in three languages.
export const REPORT_REASONS = [
  { id: 'spam', value: 'Spam or fake content', key: 'report.reason.spam' },
  { id: 'harassment', value: 'Harassment or bullying', key: 'report.reason.harassment' },
  { id: 'hate', value: 'Hate speech or discrimination', key: 'report.reason.hate' },
  { id: 'offensive', value: 'Inappropriate or offensive content', key: 'report.reason.offensive' },
  { id: 'scam', value: 'Scam or fraud', key: 'report.reason.scam' },
  { id: 'impersonation', value: 'Impersonation', key: 'report.reason.impersonation' },
  { id: 'other', value: 'Other', key: 'report.reason.other' },
] as const satisfies readonly { id: string; value: string; key: Key }[];
export type ReasonId = (typeof REPORT_REASONS)[number]['id'];

export const reasonOf = (id: string) => REPORT_REASONS.find((r) => r.id === id) ?? REPORT_REASONS[REPORT_REASONS.length - 1];

// What report() is sent today: the reason in the server's words, the details apart (≤ 2000).
export function reportArgs(id: string, details: string | null | undefined): { p_reason: string; p_details: string | null } {
  const more = (details ?? '').trim();
  return { p_reason: reasonOf(id).value, p_details: more ? more.slice(0, 2000) : null };
}

// A database from before 126 knows only report(kind, target, reason ≤ 300): the reason and the
// details travel together in that one line.
export function oldReportReason(id: string, details: string | null | undefined): string {
  const more = (details ?? '').trim();
  return (more ? `${reasonOf(id).value} — ${more}` : reasonOf(id).value).slice(0, 300);
}

// ------------------------------------------------------------------ a closed conversation

export type ClosedReason = 'you_blocked' | 'inactive' | 'left' | null | undefined;

// The one line that takes the place of the writing box (125_dms.sql). Only the one who blocked
// is told why; the one blocked reads the same line as anyone whose conversation ended.
// null: the conversation is open (or an older database says nothing about it).
export function closedLine(state: { closed?: boolean | null; can_write?: boolean | null; closed_reason?: ClosedReason }): Key | null {
  if (!state.closed && state.can_write !== false) return null;
  if (state.closed_reason === 'you_blocked') return 'dm.closed.blocked';
  if (state.closed_reason === 'left') return 'dm.closed.left';
  return 'dm.closed.inactive';
}

// Lines read before the ones on screen go in front, once each, in order of id.
export function withEarlier<T extends { id: number }>(shown: T[], earlier: T[]): T[] {
  const have = new Set(shown.map((l) => l.id));
  return [...earlier.filter((l) => !have.has(l.id)).sort((a, b) => a.id - b.id), ...shown];
}

// ------------------------------------------------------------------ the block list

// The name kept at the moment of the block (124_blocks.sql kept_name), never the handle; null
// when there was none to keep, and the screen says "a member you blocked".
export const blockedName = (b: { display_name: string | null }) => (b.display_name?.trim() ? b.display_name.trim().toLowerCase() : null);

// ------------------------------------------------------------------ an older database

// PostgREST's answer when a function is called with arguments the database does not know yet
// (the new ones of 120…130): the caller then makes the old call.
export const oldSignature = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === 'PGRST202' || /could not find the function/i.test(e.message ?? ''));
// … and when a column the app writes is not there yet (126 feedback.screen/build/platform).
export const oldColumns = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === 'PGRST204' || e.code === '42703' || /column .* does not exist|could not find the .* column/i.test(e.message ?? ''));

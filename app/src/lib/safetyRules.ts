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

// Their lines read again from the start (R4-05): a line read before keeps its place but takes
// what the server says now (taken back since, for one); lines not read before go in by id.
export function withFresh<T extends { id: number }>(shown: T[], fresh: T[]): T[] {
  const now = new Map(fresh.map((l) => [l.id, l]));
  const have = new Set(shown.map((l) => l.id));
  return [...shown.map((l) => now.get(l.id) ?? l), ...fresh.filter((l) => !have.has(l.id))].sort((a, b) => a.id - b.id);
}

// The last line of theirs that is still there (not taken back): what a block without their id
// goes through (124 block_from). null: none, and nothing to block with.
export function theirLastLine<T extends { mine: boolean; unsent?: boolean }>(lines: T[]): T | null {
  for (let i = lines.length - 1; i >= 0; i--) if (!lines[i].mine && !lines[i].unsent) return lines[i];
  return null;
}

// ------------------------------------------------------------------ the block list

// The name kept at the moment of the block (124_blocks.sql kept_name): their display name then,
// or, when they had none, their handle of that moment (no @: it is kept as a name). A database
// from before 124 keeps no name but still gives the handle of now: then that, as @handle.
// null when neither is there, and the screen says "a member you blocked".
export const blockedName = (b: { display_name: string | null; handle?: string | null }) =>
  b.display_name?.trim() ? b.display_name.trim().toLowerCase() : b.handle?.trim() ? `@${b.handle.trim().toLowerCase()}` : null;

// ------------------------------------------------------------------ a note to the team

// Its length as the server counts it (13_feedback.sql: characters, not UTF-16 units), so five
// emoji are five and not ten; and cut by characters, never in the middle of one.
export const charLength = (s: string) => [...s].length;
export const charSlice = (s: string, max: number) => [...s].slice(0, max).join('');

// ------------------------------------------------------------------ taking a request back

// A request you sent, taken back (R4-03): friend_withdraw removes only a request still waiting
// and answers false when there is none (accepted meanwhile, or gone); a database without it
// gets the old friend_remove. call is supabase.rpc, given so this can be tested.
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
export async function withdrawRequest(call: Rpc, other: string): Promise<boolean> {
  const r = await call('friend_withdraw', { p_other: other });
  if (!r.error) return r.data !== false;
  if (!oldSignature(r.error)) throw r.error;
  const old = await call('friend_remove', { p_other: other });
  if (old.error) throw old.error;
  return true;
}

// ------------------------------------------------------------------ an older database

// PostgREST's answer when a function is called with arguments the database does not know yet
// (the new ones of 120…130): the caller then makes the old call.
export const oldSignature = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === 'PGRST202' || /could not find the function/i.test(e.message ?? ''));
// … and when a column the app writes is not there yet (126 feedback.screen/build/platform).
export const oldColumns = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === 'PGRST204' || e.code === '42703' || /column .* does not exist|could not find the .* column/i.test(e.message ?? ''));

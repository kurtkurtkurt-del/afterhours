import { serverText } from '@/lib/serverText';
import { supabase } from '@/lib/supabase';
import { invalidate, outbox, pendingJobs, send } from '@/lib/offline';
import { oldSignature, type ClosedReason } from '@/lib/safetyRules';

// Direct messages (59_dms.sql, 125_dms.sql): friends only, one thread per pair. The tables are
// closed; these calls are the only way in. Who has seen what is kept on the phone
// (data/messages.ts), as for rooms and groups.
// Since 125 a conversation can be closed (a block, a closed or a deleted account): both still
// read it, nobody writes, and only the one who blocked is told why (closed_reason). The fields
// after `unread` come from 125; a database from before it leaves them undefined.
type Closed = { closed?: boolean; closed_reason?: ClosedReason; can_write?: boolean };
export type DmThread = { id: string; other_id: string | null; handle: string | null; name: string | null; last_body: string | null; last_mine: boolean | null; last_id: number | null; last_at: string; unread?: number; archived?: boolean } & Closed;
// mine is the server's (dm_thread compares with the caller); since 132 user_id is null on the
// other's lines while their card is hidden from you, so nothing here reads it to tell sides apart.
export type DmLine = { id: number; user_id: string | null; name: string | null; body: string; created_at: string; mine: boolean; unsent?: boolean } & Closed;
// The head of one conversation, even one without a line yet (125 dm_state).
export type DmState = { id: string; other_id: string | null; handle: string | null; name: string | null } & Closed;

const rpc = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
};

export const dmList = () => rpc<DmThread[]>('dm_list');
// The conversations you put away (125 dm_shelf); null when the shelf cannot be read (a database
// without it): then there is nothing to put away either, and the screen offers no archive (R4-09).
export const dmShelf = () => rpc<DmThread[]>('dm_shelf').then((r) => r ?? [], () => null);
// Put a conversation away or bring it back: your side only (125 dm_archive).
export async function dmArchive(thread: string, on: boolean) {
  await rpc<void>('dm_archive', { p_thread: thread, p_on: on });
  invalidate('dms');
}
// The head of a conversation: dm_state since 125, before that its row of dm_list; null when
// neither answers (the screen then shows what it was given).
export async function dmState(thread: string): Promise<DmState | null> {
  try {
    const rows = await rpc<DmState[] | DmState | null>('dm_state', { p_thread: thread });
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (row) return row;
  } catch {}
  try {
    return (await dmList()).find((d) => d.id === thread) ?? null;
  } catch {
    return null;
  }
}
export const dmStart = (handle: string) => rpc<string>('dm_start', { p_handle: handle });
// A line goes through the outbox (lib/offline.ts): offline it waits on the phone and
// leaves when the connection is back, in order (F28, 20.10.2026). The sender then pings
// the thread's realtime channel so the other phone reads at once instead of on its clock.
// The job's own id is the line's client id (125): a retry of the same job is the same line.
outbox('dmSend', async (j) => {
  let r = await supabase.rpc('dm_send', { p_thread: j.thread, p_body: j.body, p_client_id: j.id });
  if (r.error && oldSignature(r.error)) r = await supabase.rpc('dm_send', { p_thread: j.thread, p_body: j.body });
  if (r.error) throw r.error;
  dmPing(j.thread as string);
  return r.data as number;
}, ['dms']);
export async function dmSend(thread: string, body: string): Promise<number | null> {
  const r = await send({ kind: 'dmSend', thread, body });
  return r.queued ? null : Number(r.result);
}
// Lines written offline, still waiting, for the page to show as waiting.
export const dmWaiting = (thread: string) => pendingJobs('dmSend').filter((j) => j.thread === thread).map((j) => ({ id: -j.at, body: String(j.body), at: new Date(j.at).toISOString() }));
// 90_dm_seen.sql: the server keeps the last line each side has seen.
export const dmSeen = (thread: string, id: number) => rpc<void>('dm_seen', { p_thread: thread, p_id: id }).then(() => invalidate('dms')).catch(() => {});

// One broadcast channel per thread: no rows travel, only "look again".
export function dmPing(thread: string) {
  const ch = supabase.channel('dm:' + thread);
  ch.subscribe((state) => {
    if (state !== 'SUBSCRIBED') return;
    ch.send({ type: 'broadcast', event: 'line', payload: {} }).finally(() => supabase.removeChannel(ch));
  });
}
export function dmListen(thread: string, onLine: () => void) {
  const ch = supabase.channel('dm:' + thread).on('broadcast', { event: 'line' }, onLine).subscribe();
  return () => { supabase.removeChannel(ch); };
}
// Since 125 a line taken back stays as a mark ("a message was taken back"); before, it went.
export const dmUnsay = (id: number) => rpc<void>('dm_unsay', { p_id: id });
// after: the lines after that id (0: the last 80).
export const dmThread = (thread: string, after: number) => rpc<DmLine[]>('dm_thread', { p_thread: thread, p_after: after });
// The 50 lines before that id (125 p_before); empty on a database that cannot page back.
export const dmEarlier = (thread: string, before: number) =>
  rpc<DmLine[]>('dm_thread', { p_thread: thread, p_after: 0, p_before: before }).catch(() => [] as DmLine[]);
// How many lines one read gives at most (125): a page this full may have more behind it.
export const DM_FIRST_PAGE = 80;
export const DM_EARLIER_PAGE = 50;
export const why = (e: unknown) => serverText(e);

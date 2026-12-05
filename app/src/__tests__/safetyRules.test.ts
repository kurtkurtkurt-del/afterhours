// Reporting, blocking and a closed conversation (lib/safetyRules.ts), after the kula alignment.
import { describe, expect, it } from '@jest/globals';
import { dict } from '@/i18n/dict';
import { REPORT_REASONS, blockedName, charLength, charSlice, closedLine, oldColumns, oldReportReason, oldSignature, reasonOf, reportArgs, theirLastLine, withEarlier, withFresh, withdrawRequest } from '@/lib/safetyRules';
import { serverText } from '@/lib/serverText';
import { t } from '@/i18n/core';

describe('report reasons', () => {
  it('are the seven of 126_reports.sql, letter for letter and in order', () => {
    expect(REPORT_REASONS.map((r) => r.value)).toEqual([
      'Spam or fake content',
      'Harassment or bullying',
      'Hate speech or discrimination',
      'Inappropriate or offensive content',
      'Scam or fraud',
      'Impersonation',
      'Other',
    ]);
  });
  it('each has words in three languages', () => {
    for (const r of REPORT_REASONS) {
      const w = dict[r.key];
      expect(w.en && w.de && w.tr).toBeTruthy();
    }
  });
  it('an unknown id reads as other', () => {
    expect(reasonOf('nonsense').value).toBe('Other');
  });
  it('sends the reason in the server words and the details apart', () => {
    expect(reportArgs('scam', '  sells fake tickets ')).toEqual({ p_reason: 'Scam or fraud', p_details: 'sells fake tickets' });
    expect(reportArgs('spam', '   ')).toEqual({ p_reason: 'Spam or fake content', p_details: null });
    expect(reportArgs('other', 'x'.repeat(2500)).p_details).toHaveLength(2000);
  });
  it('an older database gets both in one line of at most 300', () => {
    expect(oldReportReason('hate', '')).toBe('Hate speech or discrimination');
    expect(oldReportReason('hate', 'words')).toBe('Hate speech or discrimination — words');
    expect(oldReportReason('other', 'y'.repeat(400))).toHaveLength(300);
  });
});

describe('a closed conversation', () => {
  it('open, or an older database that says nothing: the writing box stays', () => {
    expect(closedLine({})).toBeNull();
    expect(closedLine({ closed: false, can_write: true, closed_reason: null })).toBeNull();
  });
  it('only the one who blocked is told why', () => {
    expect(closedLine({ closed: true, closed_reason: 'you_blocked', can_write: false })).toBe('dm.closed.blocked');
  });
  it('the one blocked reads what anyone whose conversation ended reads', () => {
    expect(closedLine({ closed: true, closed_reason: 'inactive', can_write: false })).toBe('dm.closed.inactive');
    expect(closedLine({ closed: true, closed_reason: null, can_write: false })).toBe('dm.closed.inactive');
    expect(closedLine({ closed: false, can_write: false })).toBe('dm.closed.inactive');
  });
  it('a member who left', () => {
    expect(closedLine({ closed: true, closed_reason: 'left', can_write: false })).toBe('dm.closed.left');
  });
  it('no line names a block for the one blocked', () => {
    for (const k of ['dm.closed.inactive', 'dm.closed.left'] as const) {
      const w = dict[k];
      expect(`${w.en} ${w.de} ${w.tr}`).not.toMatch(/block|engel/i);
    }
  });
});

describe('earlier lines', () => {
  it('go in front, once each, in order', () => {
    const shown = [{ id: 10 }, { id: 11 }];
    expect(withEarlier(shown, [{ id: 9 }, { id: 7 }, { id: 10 }]).map((l) => l.id)).toEqual([7, 9, 10, 11]);
    expect(withEarlier(shown, [])).toEqual(shown);
  });
});

describe('the block list', () => {
  it('shows the name kept at the block (the display name, or the handle of that moment)', () => {
    expect(blockedName({ display_name: 'Lena K' })).toBe('lena k');
    expect(blockedName({ display_name: 'lena_k' , handle: null })).toBe('lena_k');
    expect(blockedName({ display_name: null })).toBeNull();
    expect(blockedName({ display_name: '  ' })).toBeNull();
  });
  it('an older database keeps no name but gives the handle of now: shown as @handle', () => {
    expect(blockedName({ display_name: null, handle: 'Tobi' })).toBe('@tobi');
    expect(blockedName({ display_name: 'Tobi B', handle: 'tobi' })).toBe('tobi b');
    expect(blockedName({ display_name: null, handle: ' ' })).toBeNull();
  });
  it('a nameless row asks about this member; unblocking promises nothing it cannot keep', () => {
    expect(dict['block.undo.title.someone'].tr).toBe('bu üyenin engeli kaldırılsın mı?');
    for (const k of ['block.body', 'block.undo.body'] as const) {
      const w = dict[k];
      expect(`${w.en} ${w.de} ${w.tr}`).not.toMatch(/everything is as it was|alles (ist )?wie vorher|her şey eskisi gibi|engelden önceki gibi/i);
    }
    expect(`${dict['block.body'].en} ${dict['block.body'].de} ${dict['block.body'].tr}`).not.toMatch(/friend|freund|arkadaş|bond|verbindung|bağ/i);
    expect(dict['block.undo.body'].tr).toBe('engeli kaldırınca, aranızda duran bir bağ varsa kaldığı yerden sürer.');
  });
});

describe('blocking through a line (R4-05)', () => {
  const l = (id: number, mine: boolean, unsent = false) => ({ id, mine, unsent });
  it('their last line still there, never one taken back or mine', () => {
    expect(theirLastLine([l(1, false), l(2, false, true), l(3, true)])?.id).toBe(1);
    expect(theirLastLine([l(1, false, true), l(2, true)])).toBeNull();
    expect(theirLastLine([])).toBeNull();
  });
  it('lines read again take what the server says now, new ones go in by id', () => {
    const shown = [l(1, false), l(2, false), l(4, true)];
    const fresh = [l(2, false, true), l(3, false), l(4, true)];
    const got = withFresh(shown, fresh);
    expect(got.map((x) => x.id)).toEqual([1, 2, 3, 4]);
    expect(got.find((x) => x.id === 2)?.unsent).toBe(true);
    expect(theirLastLine(withFresh([l(5, false)], [l(5, false, true)]))).toBeNull();
  });
});

describe('a note to the team (R4-07)', () => {
  it('counts characters as the server does, not UTF-16 units', () => {
    expect('🎉🎉🎉🎉🎉'.length).toBe(10);
    expect(charLength('🎉🎉🎉🎉🎉')).toBe(5);
    expect(charSlice('a🎉b🎉', 2)).toBe('a🎉');
  });
  it('the check constraint reads as the short-note line, slow down as later (R4-08)', () => {
    expect(serverText({ message: 'new row for relation "feedback" violates check constraint "feedback_body_check"' })).toBe(t('feedback.short'));
    expect(serverText({ message: 'slow down: too many in a short time' })).toBe(t('err.slow'));
    expect(t('err.slow')).not.toBe(t('err.too.many'));
    expect(serverText({ message: 'too many for today' })).toBe(t('err.too.many'));
    expect(dict['err.slow'].tr).toMatch(/biraz sonra yeniden dene/);
  });
});

describe('taking a request back (R4-03)', () => {
  type Answer = { data: unknown; error: { code?: string; message?: string } | null };
  const rpc = (answers: Record<string, Answer>) => {
    const calls: string[] = [];
    const call = (fn: string) => {
      calls.push(fn);
      return Promise.resolve(answers[fn] ?? { data: null, error: { message: 'unexpected' } });
    };
    return { call, calls };
  };
  it('a request still waiting goes', async () => {
    const r = rpc({ friend_withdraw: { data: true, error: null } });
    await expect(withdrawRequest(r.call, 'x')).resolves.toBe(true);
    expect(r.calls).toEqual(['friend_withdraw']);
  });
  it('accepted meanwhile: false, and nothing else is called (no friend_remove)', async () => {
    const r = rpc({ friend_withdraw: { data: false, error: null } });
    await expect(withdrawRequest(r.call, 'x')).resolves.toBe(false);
    expect(r.calls).toEqual(['friend_withdraw']);
  });
  it('an older database without friend_withdraw: the old friend_remove', async () => {
    const r = rpc({ friend_withdraw: { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.friend_withdraw(p_other)' } }, friend_remove: { data: true, error: null } });
    await expect(withdrawRequest(r.call, 'x')).resolves.toBe(true);
    expect(r.calls).toEqual(['friend_withdraw', 'friend_remove']);
  });
  it('a real refusal is thrown, never turned into the old call', async () => {
    const r = rpc({ friend_withdraw: { data: null, error: { code: 'P0001', message: 'this account is closed' } } });
    await expect(withdrawRequest(r.call, 'x')).rejects.toMatchObject({ message: 'this account is closed' });
    expect(r.calls).toEqual(['friend_withdraw']);
  });
});

describe('an older database', () => {
  it('a call with arguments it does not know', () => {
    expect(oldSignature({ code: 'PGRST202', message: 'x' })).toBe(true);
    expect(oldSignature({ message: 'Could not find the function public.dm_send(p_body, p_client_id, p_thread) in the schema cache' })).toBe(true);
    expect(oldSignature({ code: '42501', message: 'no such conversation' })).toBe(false);
    expect(oldSignature(null)).toBe(false);
  });
  it('a column it does not have', () => {
    expect(oldColumns({ code: 'PGRST204', message: "Could not find the 'screen' column of 'feedback'" })).toBe(true);
    expect(oldColumns({ code: '23514', message: 'violates check constraint' })).toBe(false);
  });
});

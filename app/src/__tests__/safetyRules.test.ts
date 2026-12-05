// Reporting, blocking and a closed conversation (lib/safetyRules.ts), after the kula alignment.
import { describe, expect, it } from '@jest/globals';
import { dict } from '@/i18n/dict';
import { REPORT_REASONS, blockedName, closedLine, oldColumns, oldReportReason, oldSignature, reasonOf, reportArgs, withEarlier } from '@/lib/safetyRules';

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
  it('shows the kept name, never the handle', () => {
    expect(blockedName({ display_name: 'Lena K' })).toBe('lena k');
    expect(blockedName({ display_name: null })).toBeNull();
    expect(blockedName({ display_name: '  ' })).toBeNull();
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

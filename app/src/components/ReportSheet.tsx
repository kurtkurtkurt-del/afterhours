import { useRef, useState } from 'react';
import { serverText } from '@/lib/serverText';
import { Alert } from 'react-native';
import CodeSheet from '@/components/CodeSheet';
import PickerSheet from '@/components/PickerSheet';
import { confirmBlock } from '@/components/People';
import { report, type ReportKind } from '@/data/safety';
import { REPORT_REASONS, reasonOf, type ReasonId } from '@/lib/safetyRules';
import { useLang } from '@/i18n';

// Report anything but a post (51_safety.sql, 126_reports.sql). Two steps, as the sister app
// asks: one of the seven reasons (required), then a few words if wanted. Every report in
// the app comes through here, so every one asks the same way.
// const { ask, sheet } = useReport(); … ask('comment', id) … render {sheet}.
// who: when the thing is a person's (their profile, their message), the thanks offers to block
// them too; block is how (block_user with their id, or block_from with what they wrote).
export type ReportWho = { name: string; block: () => Promise<unknown>; done?: () => void };
type Asked = { kind: ReportKind; target: string; who?: ReportWho; reason?: ReasonId };

// The picker closes before the second sheet opens: a Modal opened while another is still
// closing locks Android (lib/dialog.ts closeDialog waits the same 260 ms).
const BETWEEN = 260;

export function useReport() {
  const { t } = useLang();
  const [what, setWhat] = useState<Asked | null>(null);
  const [step, setStep] = useState<'why' | 'more' | null>(null);
  // the picker says "closed" right after "picked": this tells the two apart, before a render
  const reason = useRef<ReasonId | null>(null);
  // one report per ask: a second tap on "report" in the same frame still reads the old state,
  // so the lock is a ref, set on the first tap and opened again by the next ask
  const sent = useRef(false);

  const ask = (kind: ReportKind, target: string, who?: ReportWho) => {
    reason.current = null;
    sent.current = false;
    setWhat({ kind, target, who });
    setStep('why');
  };
  const shut = () => {
    setStep(null);
    setWhat(null);
  };
  const thanks = (w: Asked) => {
    const who = w.who;
    if (!who) return Alert.alert(t('posts.report'), t('posts.report.done'));
    Alert.alert(t('posts.report'), t('posts.report.done'), [
      { text: t('word.ok'), style: 'cancel' },
      { text: t('report.block', { name: who.name }), style: 'destructive', onPress: () => confirmBlock({ name: who.name, run: who.block }, t, () => who.done?.()) },
    ]);
  };
  const submit = (details: string) => {
    if (sent.current) return;
    const w = what;
    const why = w?.reason;
    shut();
    if (!w || !why) return;
    sent.current = true;
    report(w.kind, w.target, why, details).then(
      () => thanks(w),
      (e) => Alert.alert(t('posts.report'), serverText(e)),
    );
  };

  const sheet = (
    <>
      <PickerSheet
        open={step === 'why'}
        title={t('report.why')}
        options={REPORT_REASONS.map((r) => ({ id: r.id, label: t(r.key) }))}
        selected={null}
        onSelect={(id) => {
          reason.current = id as ReasonId;
          setWhat((w) => (w ? { ...w, reason: id as ReasonId } : w));
          setStep(null);
          setTimeout(() => setStep('more'), BETWEEN);
        }}
        onClose={() => {
          if (!reason.current) shut();
        }}
      />
      <CodeSheet
        key={what && step === 'more' ? `${what.kind}:${what.target}` : 'shut'}
        open={step === 'more'}
        title={what?.reason ? `${t(reasonOf(what.reason).key)} · ${t('report.details')}` : t('report.details')}
        go={t('posts.report')}
        error={null}
        multiline
        maxLength={2000}
        label={t('report.details')}
        onSubmit={submit}
        onClose={shut}
      />
    </>
  );
  return { ask, sheet };
}

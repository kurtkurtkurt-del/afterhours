import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import CodeSheet from '@/components/CodeSheet';
import { FEEDBACK_MAX, FEEDBACK_MIN, sendFeedback, type FeedbackScreen } from '@/data/feedback';
import { charLength } from '@/lib/safetyRules';
import { serverText } from '@/lib/serverText';
import { useLang } from '@/i18n';

// A note to the team without leaving the app (J-010): the "send us a note" row in settings
// opened the site's feedback page before. One sheet, a few lines, sent as it is.
// const { open, sheet } = useFeedback('settings'); … open() … render {sheet}.
export function useFeedback(screen: FeedbackScreen) {
  const { t } = useLang();
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  // the lock: a second tap in the same frame still sees busy false, the ref does not
  const sending = useRef(false);
  const submit = (body: string) => {
    if (sending.current) return;
    // characters, as the server counts them: five emoji are five (R4-07)
    if (charLength(body.trim()) < FEEDBACK_MIN) return setError(t('feedback.short'));
    sending.current = true;
    setBusy(true);
    setError(null);
    sendFeedback(body, screen).then(
      () => {
        sending.current = false;
        setBusy(false);
        setShown(false);
        Alert.alert(t('settings.feedback'), t('feedback.sent'));
      },
      (e) => {
        sending.current = false;
        setBusy(false);
        setError(serverText(e));
      },
    );
  };
  const sheet = (
    <CodeSheet
      key={`feedback:${round}`}
      open={shown}
      title={t('settings.feedback')}
      go={busy ? t('word.moment') : t('feedback.send')}
      error={error}
      multiline
      maxLength={FEEDBACK_MAX}
      placeholder={t('settings.feedback.hint')}
      label={t('settings.feedback')}
      onSubmit={submit}
      onClose={() => setShown(false)}
    />
  );
  return {
    open: () => {
      setError(null);
      setRound((r) => r + 1);
      setShown(true);
    },
    sheet,
  };
}

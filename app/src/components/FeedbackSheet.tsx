import { useState } from 'react';
import { Alert } from 'react-native';
import CodeSheet from '@/components/CodeSheet';
import { FEEDBACK_MAX, FEEDBACK_MIN, sendFeedback, type FeedbackScreen } from '@/data/feedback';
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
  const submit = (body: string) => {
    if (busy) return;
    if (body.trim().length < FEEDBACK_MIN) return setError(t('feedback.short'));
    setBusy(true);
    setError(null);
    sendFeedback(body, screen).then(
      () => {
        setBusy(false);
        setShown(false);
        Alert.alert(t('settings.feedback'), t('feedback.sent'));
      },
      (e) => {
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

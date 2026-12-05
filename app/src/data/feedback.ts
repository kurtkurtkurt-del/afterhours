import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import { charSlice, oldColumns } from '@/lib/safetyRules';

// A note to the team from inside the app (13_feedback.sql): the same table the site's
// feedback page writes, read by the admin only. 10–2000 characters; five a day for a
// signed-in writer (126). Since 126 the note also says where it was written (screen), which
// build and which platform; a database from before 126 takes the note without them.
export const FEEDBACK_MIN = 10;
export const FEEDBACK_MAX = 2000;
export type FeedbackScreen = 'deck' | 'map' | 'people' | 'sparks' | 'messages' | 'profile' | 'settings' | 'other';

export async function sendFeedback(body: string, screen: FeedbackScreen = 'other') {
  const text = charSlice(body.trim(), FEEDBACK_MAX);
  const base = { kind: 'other', body: text };
  const build = String(Constants.expoConfig?.version ?? '').slice(0, 40) || null;
  const platform = Platform.OS === 'ios' || Platform.OS === 'android' || Platform.OS === 'web' ? Platform.OS : null;
  const { error } = await supabase.from('feedback').insert({ ...base, screen, build, platform });
  if (!error) return;
  if (!oldColumns(error)) throw error;
  const again = await supabase.from('feedback').insert(base);
  if (again.error) throw again.error;
}

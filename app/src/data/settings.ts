import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { supabase } from '@/lib/supabase';
import { must, remember, send } from '@/lib/offline';

// profile_settings row: only the owner reads and writes it (12_profiles.sql).
export type Settings = {
  kept_visibility: 'friends' | 'private';
  discoverable: boolean;
  notify_email: boolean;
  locale: 'en' | 'de' | 'tr';
  // 26_push.sql; missing until that file is applied, which reads as on
  notify_requests?: boolean;
  notify_accepts?: boolean;
  notify_matches?: boolean;
  notify_live?: boolean;
  notify_nights?: boolean;
  notify_rooms?: boolean;
  notify_replies?: boolean;
  notify_digest?: boolean;
  notify_djs?: boolean;
  notify_waves?: boolean;
  // 26 + 34_spark_push.sql
  notify_sparks?: boolean;
  // 48_group_push.sql
  notify_groups?: boolean;
  notify_posts?: boolean;
  notify_dms?: boolean;
};

export async function fetchSettings(userId: string): Promise<Settings | null> {
  const data = await remember('settings', '', () => must(supabase.from('profile_settings').select('*').eq('user_id', userId).maybeSingle())).catch(() => null);
  return (data as Settings | null) ?? null;
}

export async function saveSettings(userId: string, patch: Partial<Settings>) {
  // Switch changes are queued while offline.
  await send({ kind: 'settings', userId, patch });
}

// ok · empty · format · taken · yours
export async function handleStatus(handle: string): Promise<string> {
  const { data, error } = await supabase.rpc('handle_status', { p_handle: handle });
  if (error) throw error;
  return String(data);
}

// Finishes registration / updates the profile. Returns 'ok' or an error code; since 122 a
// refused name answers name:long · name:reserved · name:character (a name is 1–80 characters).
// A database from before 122 still holds names to 40 with a check: read as name:long.
export async function saveProfile(p: { handle: string; name: string; city: string | null; bio: string }): Promise<string> {
  const { data, error } = await supabase.rpc('profile_setup', {
    p_handle: p.handle,
    p_display_name: p.name,
    p_city_slug: p.city,
    p_bio: p.bio,
  });
  if (error && /profiles_name_length/.test(error.message)) return 'name:long';
  if (error) throw error;
  return String(data);
}

export async function exportMe(): Promise<string> {
  const { data, error } = await supabase.rpc('export_me');
  if (error) throw error;
  return JSON.stringify(data, null, 2);
}

// "download my data": the export as a file in your hands, not a number on a screen
// (F2, 20.10.2026). On the phone it is written to the cache and handed to the share
// sheet (Files, Drive, mail); in the browser it downloads. Returns the file name.
export async function exportToFile(): Promise<string> {
  const json = await exportMe();
  const name = `afterhours-${new Date().toISOString().slice(0, 10)}.json`;
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return name;
  }
  const file = new File(Paths.cache, name);
  file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: name, UTI: 'public.json' });
  return name;
}

// 41_account_types.sql + 42_staff.sql. The code (the name the list shows) switches
// between normal user and dj; community manager and admin are given.
export type AccountType = 'user' | 'dj' | 'community_manager' | 'admin';
export const ACCOUNT_TYPES: { id: AccountType; label: string }[] = [
  { id: 'user', label: 'normal user' },
  { id: 'dj', label: 'dj' },
  { id: 'community_manager', label: 'community manager' },
  { id: 'admin', label: 'admin' },
];

// ok · code (wrong code) · type · locked (given by an admin, 42_staff.sql)
export async function setAccountType(type: AccountType, code: string): Promise<string> {
  const { data, error } = await supabase.rpc('set_account_type', { p_type: type, p_code: code });
  if (error) throw error;
  return String(data);
}

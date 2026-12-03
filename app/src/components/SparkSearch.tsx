import { Platform, Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { router } from 'expo-router';
import type { SparkEntry } from '@/components/Deck';
import { sparkWords } from '@/content/sparks';
import { useLang, type Lang } from '@/i18n';
import { translator } from '@/i18n/core';
import { colors, fonts, radius } from '@/theme/tokens';
import { brand } from '@/theme/layout';

// Finding a spark by typing (owner, 03.12.2026: "spark'taki listeye gelince yukarıya bir de
// arama yeri ekle"). The field sits on top of the spark list and the spark wall; the deck has
// none. "bask" finds basketball, "sessiz" charades in Turkish, English words always work.

// Lower-case and without accents, so "İstanbul", "istanbul" and "ıstanbul" are one word:
// ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c, ä/a, ß/ss (and the other Latin accents with them).
export const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ß/g, 'ss')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// Every word typed must be found somewhere in the spark's words; "ping pong" also finds
// "pingpong" (the words run together).
export function matches(hay: string, q: string) {
  const words = fold(q).split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return true;
  const h = fold(hay);
  const tight = h.replace(/[^a-z0-9]+/g, '');
  return words.every((w) => h.includes(w)) || tight.includes(words.join(''));
}

// What a spark (or a friend's invite) is found by: its kind, title and line in the app's
// language, the same in English, and for an invite its own title and the host.
export function sparkHay(e: SparkEntry, lang: Lang) {
  const here = translator(lang).t;
  const en = translator('en').t;
  const s = e.spark;
  const mine = sparkWords(s, lang, here);
  const eng = sparkWords(s, 'en', en);
  const inv = e.invite;
  return [s.kind, here(s.label), mine.title, mine.line, en(s.label), eng.title, eng.line, inv?.title, inv?.host_name, inv?.host_handle].filter(Boolean).join(' · ');
}

export function SparkSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useLang();
  return (
    <View style={styles.field}>
      {/* a loupe drawn by hand: the ring a little open, the handle a short stroke */}
      <Svg width={16} height={16} viewBox="0 0 16 16">
        <Path d="M11.2 6.9a4.4 4.4 0 1 1-1.3-3.1" stroke={colors.mute} strokeWidth={1.6} strokeLinecap="round" fill="none" />
        <Path d="M10.3 10.4l3.6 3.5" stroke={colors.mute} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={t('flow.find')}
        placeholderTextColor={colors.meta}
        selectionColor={colors.spot}
        cursorColor={colors.paper}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel={t('flow.find')}
        style={[styles.input, NO_RING]}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('flow.find.clear')} style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
          <Svg width={10} height={10} viewBox="0 0 10 10">
            <Path d="M2 2l6 6M8 2 2 8" stroke={colors.ink} strokeWidth={1.6} strokeLinecap="round" />
          </Svg>
        </Pressable>
      ) : null}
    </View>
  );
}

// Nothing found: one calm line, and a way on (the + of the flow, where your own begins).
export function SparkNone() {
  const { t } = useLang();
  return (
    <View style={styles.none}>
      <Text style={styles.noneText}>{t('flow.find.none')}</Text>
      <Pressable onPress={() => router.push('/make')} hitSlop={8} accessibilityRole="button" style={({ pressed }) => [styles.noneGo, pressed && styles.pressed]}>
        <Text style={styles.noneGoText}>{t('flow.find.own')}</Text>
      </Pressable>
    </View>
  );
}

export const SEARCH_H = 44;
// the pill is the field: no browser focus ring drawn inside it on the web ('none' is not in RN's types)
const NO_RING = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;

const styles = StyleSheet.create({
  field: { marginHorizontal: brand.left, height: SEARCH_H, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.ink3, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 8, gap: 10 },
  input: { flex: 1, height: SEARCH_H, fontFamily: fonts.regular, fontSize: 15, letterSpacing: -0.1, color: colors.paper, paddingVertical: 0 },
  clear: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.mute, alignItems: 'center', justifyContent: 'center', marginRight: 2 },
  pressed: { opacity: 0.6 },
  none: { alignItems: 'center', marginTop: 40, paddingHorizontal: brand.left, gap: 12 },
  noneText: { fontFamily: fonts.regular, fontSize: 14, color: colors.mute, textAlign: 'center' },
  noneGo: { height: 34, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.ink3, justifyContent: 'center' },
  noneGoText: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.paper },
});

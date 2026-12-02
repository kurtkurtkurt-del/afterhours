import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BackButton from '@/components/BackButton';
import Input from '@/components/Input';
import { useReport } from '@/components/ReportSheet';
import { reasonCode, reasons, roomInfo, roomList, roomPost, type RoomInfo, type RoomPost } from '@/data/checkin';
import { markRoomSeen } from '@/data/messages';
import { upperData, useLang } from '@/i18n';
import { fetchNight } from '@/data/deck';
import { useShelf } from '@/lib/offline';
import { colors, fonts, radius, barStyle } from '@/theme/tokens';
import { brand } from '@/theme/layout';
import { usePullRefresh } from '@/components/Refresh';
import { closedUnless } from '@/lib/closed';
import { ROOMS_ON } from '@/content/flags';

const two = (n: number) => String(n).padStart(2, '0');
const left = (iso: string) => {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  return { h: Math.floor(ms / 3600_000), m: two(Math.floor((ms % 3600_000) / 60_000)) };
};
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
const ddmm = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : `${two(d.getDate())}.${two(d.getMonth() + 1)}`;
};

// The moment: the night's chat room. Attendees can post for 48 hours; it stays readable forever.
// "a · thread": name and time as small meta, your own lines right-aligned with a red rule, input at the bottom.
function RoomScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const insets = useSafeAreaInsets();
  const refresh = usePullRefresh();
  const { t, tn, up } = useLang();
  // A long press on someone's line reports it (51_safety.sql).
  const reporting = useReport();
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [night, setNight] = useState<{ title: string; starts_at: string | null } | null>(null);
  const [posts, setPosts] = useState<RoomPost[]>([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [, setTick] = useState(0);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 60_000); // refresh the time left every minute
    return () => clearInterval(timer);
  }, []);
  // What is on screen is what you have seen (the messages button counts the rest).
  useEffect(() => {
    if (posts.length) markRoomSeen(slug, posts.length);
  }, [slug, posts.length]);

  const load = useCallback(async () => {
    const i = await roomInfo(slug).catch(() => null);
    setInfo(i);
    if (i?.checked_in) setPosts(await roomList(slug).catch(() => []));
  }, [slug]);
  const fresh = useShelf('roomInfo', 'roomList');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [, n] = await Promise.all([
        load(),
        fetchNight(slug).catch(() => null),
      ]);
      if (!cancelled && n) setNight({ title: n.title, starts_at: n.starts_at });
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, load, fresh]);

  // Poll for new lines every 20 s while the room is open.
  const open = !!info?.checked_in && !info.frozen;
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      roomList(slug).then(setPosts).catch(() => {});
    }, 20_000);
    return () => clearInterval(timer);
  }, [open, slug]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await roomPost(slug, body);
      setText('');
      setNote(null);
      await load();
    } catch (e) {
      setNote(reasonCode(e)); // store the code; the string is resolved at render time
    }
    setSending(false);
  };

  const remaining = info ? left(info.freeze_at) : null;
  const frozen = !!info && (info.frozen || !remaining);
  // A one-line heading is fine too: blank lines are skipped.
  const title = [t('room.title.1'), t('room.title.2')].filter(Boolean).join('\n');

  return (
    <View style={styles.root}>
      <StatusBar style={barStyle} />
      <View style={styles.band} pointerEvents="box-none">
        <BackButton lift={open ? 96 : 0} />
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView refreshControl={refresh}
          ref={scroll}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        >
          {/* Heading: the / moment. on the left, time left on the right. */}
          <View style={styles.head}>
            <Text style={[styles.moment, frozen && styles.momentFrozen]}>{title}</Text>
            <View style={styles.clock}>
              <Text style={frozen ? styles.jetMeta : styles.jetRed}>{frozen ? up(t('room.sealed')) : remaining ? up(t('room.left', remaining)) : null}</Text>
              <Text style={styles.jetMeta}>{up(frozen ? t('room.forever') : t('room.then'))}</Text>
            </View>
          </View>
          <Text style={styles.jetMeta}>
            {[night ? upperData(night.title) : null, ddmm(night?.starts_at ?? null), info ? up(tn('room.count', info.who_count)) : null].filter(Boolean).join(' · ')}
          </Text>

          {/* Lines fill from the bottom up. */}
          <View style={styles.thread}>
            {!info ? (
              <Text style={styles.note}>{t('room.opening')}</Text>
            ) : !info.checked_in ? (
              <Text style={styles.note}>{t('room.only')}</Text>
            ) : posts.length === 0 ? (
              <Text style={styles.note}>{frozen ? t('room.empty.frozen') : t('room.empty.open')}</Text>
            ) : (
              posts.map((p) => (
                <Pressable key={p.id} onLongPress={p.mine || p.waiting ? undefined : () => reporting.ask('room_post', p.id)} style={[styles.line, p.mine && styles.lineMine]}>
                  <Text style={[styles.jetMeta, p.mine && styles.jetRed]}>
                    {p.mine ? up(t('room.you')) : upperData(p.who)} · {p.waiting ? up(t('offline.waiting')) : hhmm(p.created_at)}
                  </Text>
                  <Text style={[styles.text, p.mine && styles.textMine]}>{p.body}</Text>
                </Pressable>
              ))
            )}
          </View>
        </ScrollView>

        {open ? (
          <View style={[styles.compose, { paddingBottom: insets.bottom + 44 }]}>
            <View style={styles.composeRow}>
              <View style={{ flex: 1 }}>
                <Input value={text} onChangeText={setText} placeholder={t('room.placeholder')} maxLength={200} returnKeyType="send" onSubmitEditing={send} />
              </View>
              <Pressable onPress={send} disabled={!text.trim() || sending} style={({ pressed }) => [styles.sendBtn, (!text.trim() || sending) && styles.sendOff, pressed && styles.pressed]}>
                <Text style={styles.sendText}>{sending ? '…' : t('comments.say')}</Text>
              </Pressable>
            </View>
            {note ? <Text style={styles.noteSmall}>{reasons[note] ? t(reasons[note]) : note}</Text> : null}
          </View>
        ) : (
          <View style={{ height: insets.bottom + 44 }} />
        )}
      </KeyboardAvoidingView>
      {reporting.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: brand.top, zIndex: 2 },
  body: { flexGrow: 1, paddingTop: brand.top - 16, paddingHorizontal: brand.left, paddingBottom: 14 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 },
  moment: { fontFamily: fonts.logo, fontSize: 56, lineHeight: 48, letterSpacing: -1.5, color: colors.spotText },
  momentFrozen: { color: colors.meta },
  clock: { alignItems: 'flex-end', gap: 3, paddingBottom: 4 },
  jetRed: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.2, color: colors.spotText },
  jetMeta: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.2, color: colors.meta },
  thread: { flexGrow: 1, justifyContent: 'flex-end', gap: 14, paddingTop: 22 },
  line: { gap: 3, maxWidth: '82%', alignSelf: 'flex-start' },
  lineMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  text: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: colors.paper },
  textMine: { textAlign: 'right', borderRightWidth: 2, borderRightColor: colors.spot, paddingRight: 10 },
  note: { fontFamily: fonts.regular, fontSize: 15, color: colors.paper2, opacity: 0.85 },
  noteSmall: { fontFamily: fonts.regular, fontSize: 12, color: colors.mute },
  compose: { paddingHorizontal: brand.left, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.ink3, backgroundColor: colors.ink },
  composeRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  sendBtn: { backgroundColor: colors.spot, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.pill },
  sendOff: { opacity: 0.4 },
  sendText: { fontFamily: fonts.medium, fontSize: 13, color: colors.ink },
  pressed: { opacity: 0.7 },
});

// Closed for the minimum viable product (content/flags.ts).
export default closedUnless(ROOMS_ON, RoomScreen);

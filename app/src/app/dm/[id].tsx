import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type AccessibilityActionEvent } from 'react-native';
import KeyboardSafe from '@/components/KeyboardSafe';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BackButton from '@/components/BackButton';
import { Said } from '@/components/StaffPage';
import { useReport, type ReportWho } from '@/components/ReportSheet';
import { confirmBlock } from '@/components/People';
import { DM_EARLIER_PAGE, DM_FIRST_PAGE, dmEarlier, dmListen, dmSend, dmState, dmThread, dmUnsay, dmWaiting, why, type DmLine, type DmState } from '@/data/dms';
import { blockFrom, blockUser } from '@/data/friends';
import { markDmSeen } from '@/data/messages';
import { closedLine, theirLastLine, withEarlier, withFresh } from '@/lib/safetyRules';
import { useLang } from '@/i18n';
import type { Key } from '@/i18n/dict';
import { colors, fonts, barStyle } from '@/theme/tokens';
import { brand } from '@/theme/layout';

// A direct conversation (59_dms.sql, 125_dms.sql): you and one friend. New lines are read
// every 3 s while the page is open; a long press on your own line takes it back, on theirs
// it asks: report or block. The other person's name comes with the conversation's head
// (dm_state) or their first line (?name= until then); the name on top opens their profile
// and ··· offers profile · report · block. Scrolling to the top reads the lines before.
// A closed conversation (a block, a closed or a deleted account) is still read, and a
// single line stands where the writing box was; only the one who blocked is told why.
// A night in a message (nudge a friend sends the site link): the link becomes a button that
// opens the night in the app, and the words stay (owner, 22.10.2026: no link to read).
const NIGHT_LINK = /https?:\/\/\S*?(?:explore\/event\/index\.html\?slug=|\/night\/)([A-Za-z0-9-]+)\S*/;
function nightOf(body: string): { text: string; slug: string | null } {
  const m = NIGHT_LINK.exec(body);
  if (!m) return { text: body, slug: null };
  return { text: body.replace(m[0], '').replace(/\s+$/, ''), slug: decodeURIComponent(m[1]) };
}

export default function DmScreen() {
  // draft: a line written for you elsewhere (ask for an intro, people-map.tsx); it waits in the box, unsent
  const { id, name: given, draft } = useLocalSearchParams<{ id: string; name?: string; draft?: string }>();
  const { t } = useLang();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(given ?? '');
  const [lines, setLines] = useState<DmLine[]>([]);
  const [text, setText] = useState(draft ?? '');
  const [said, setSaid] = useState<string | null>(null);
  const last = useRef(0);
  const scroll = useRef<ScrollView>(null);
  // the head of the conversation (who, whether it is closed); null until read or on an old database
  const [head, setHead] = useState<DmState | null>(null);
  const [shut, setShut] = useState<Key | null>(null);
  // paging back (125): whether lines may wait before the first one shown
  const [hasEarlier, setHasEarlier] = useState(false);
  const firstRead = useRef(true);
  const earlierBusy = useRef(false);
  const contentH = useRef(0);
  const offset = useRef(0);
  const keepFrom = useRef<number | null>(null);
  const settled = useRef(false);

  useEffect(() => {
    let live = true;
    dmState(id).then((s) => {
      if (!live || !s) return;
      setHead(s);
      if (s.name) setName(s.name.toLowerCase());
      if (s.closed !== undefined || s.can_write !== undefined) setShut(closedLine(s));
    });
    return () => {
      live = false;
    };
  }, [id]);

  const more = useCallback(
    () =>
      dmThread(id, last.current).then((got) => {
        if (firstRead.current) {
          firstRead.current = false;
          setHasEarlier(got.length >= DM_FIRST_PAGE);
        }
        if (!got.length) return;
        const newest = got[got.length - 1];
        if (newest.closed !== undefined || newest.can_write !== undefined) setShut(closedLine(newest));
        last.current = newest.id;
        markDmSeen(id, last.current);
        const theirs = got.find((l) => !l.mine && l.name);
        if (theirs?.name) setName(theirs.name.toLowerCase());
        setLines((l) => [...l, ...got.filter((g) => !l.some((x) => x.id === g.id))]);
      }, (e) => setSaid(why(e))),
    [id],
  );
  // The thread's channel says when a line lands (data/dms.ts dmPing); the clock is only a
  // fallback for a channel that did not connect, and for lines sent from the outbox.
  useEffect(() => {
    more();
    const stop = dmListen(id, more);
    const timer = setInterval(more, 15000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [id, more]);
  const [waiting, setWaiting] = useState(() => dmWaiting(id));

  const send = () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    dmSend(id, body).then(
      (sent) => {
        if (sent === null) setWaiting(dmWaiting(id));
        else more();
      },
      (e) => {
        setText(body);
        setSaid(why(e));
      },
    );
  };
  // Taken back: since 125 the line stays as a mark the other side sees ("a message was taken
  // back"), and the question says so (R4-06); before 125 it was gone after the next read.
  const drop = (l: DmLine) =>
    Alert.alert(t('dm.unsay.ask'), undefined, [
      { text: t('block.keep'), style: 'cancel' },
      { text: t('dm.unsay'), style: 'destructive', onPress: () => dmUnsay(l.id).then(() => setLines((x) => x.map((y) => (y.id === l.id ? { ...y, body: '', unsent: true } : y))), (e) => setSaid(why(e))) },
    ]);
  const reporting = useReport();
  const time = (iso: string) => iso.slice(11, 16);

  // Lines before the first one shown, when scrolled to the top (125 p_before).
  const earlier = () => {
    if (!hasEarlier || earlierBusy.current || !lines.length) return;
    earlierBusy.current = true;
    dmEarlier(id, lines[0].id)
      .then((got) => {
        setHasEarlier(got.length >= DM_EARLIER_PAGE);
        if (!got.length) return;
        keepFrom.current = contentH.current;
        setLines((l) => withEarlier(l, got));
      })
      .finally(() => {
        earlierBusy.current = false;
      });
  };

  // Who they are, and how to block them: by id when their card is open to you, otherwise by a
  // line they wrote (124 block_from). Nothing to block once you have (the line says so).
  // Which line is theirs is the server's mine (dm_thread), never user_id: since 132 user_id is
  // null on their lines while their card is hidden from you.
  const shownName = name || t('dm.member');
  const theirLast = theirLastLine(lines);
  const otherId = head?.other_id ?? null;
  // Through a line (R4-05): block_from says yes even when the line is gone, so the lines are read
  // again from the start first (the screen only reads new ids and misses one taken back since).
  // The line pressed if it is still there, else their last one still there; none: no block, and
  // the screen says so instead of a success.
  const blockByLine = async (prefer: number) => {
    let page = await dmThread(id, 0);
    const read = [...page];
    const still = (p: DmLine[]) => p.find((l) => l.id === prefer && !l.mine && !l.unsent) ?? null;
    let line = still(page) ?? theirLastLine(page);
    let more = page.length >= DM_FIRST_PAGE;
    for (let n = 0; !line && more && page.length && n < 10; n++) {
      page = await dmEarlier(id, page[0].id);
      read.push(...page);
      line = still(page) ?? theirLastLine(page);
      more = page.length >= DM_EARLIER_PAGE;
    }
    setLines((l) => withFresh(l, read));
    if (!line) throw new Error(t('dm.block.stale'));
    await blockFrom('dm_message', String(line.id));
  };
  const blockWith = (line: DmLine | null): (() => Promise<unknown>) | null =>
    shut === 'dm.closed.blocked' ? null : otherId ? () => blockUser(otherId) : line ? () => blockByLine(line.id) : null;
  const whoFor = (line: DmLine | null): ReportWho | undefined => {
    const block = blockWith(line);
    return block ? { name: shownName, block, done: () => router.back() } : undefined;
  };
  const askBlock = (block: () => Promise<unknown>) => confirmBlock({ name: shownName, run: block }, t, () => router.back());
  const openProfile = () => head?.handle && router.push({ pathname: '/person/[handle]', params: { handle: head.handle } });
  // ··· in the band: their profile, report them, block them (J-001).
  const headMenu = () => {
    const block = blockWith(theirLast);
    Alert.alert(shownName, undefined, [
      ...(head?.handle ? [{ text: t('dm.profile'), onPress: openProfile }] : []),
      ...(otherId ? [{ text: t('posts.report'), onPress: () => reporting.ask('profile', otherId, whoFor(theirLast)) }] : []),
      ...(block ? [{ text: t('block.do'), style: 'destructive' as const, onPress: () => askBlock(block) }] : []),
      { text: t('block.keep'), style: 'cancel' as const },
    ]);
  };
  const hasMenu = !!head?.handle || !!otherId || !!blockWith(theirLast);
  // A long press on their line: report it, or block whoever wrote it (J-003, J-012).
  const lineMenu = (l: DmLine) => {
    const block = blockWith(l);
    Alert.alert(shownName, undefined, [
      { text: t('posts.report'), onPress: () => reporting.ask('dm_message', String(l.id), whoFor(l)) },
      ...(block ? [{ text: t('block.do'), style: 'destructive' as const, onPress: () => askBlock(block) }] : []),
      { text: t('block.keep'), style: 'cancel' as const },
    ]);
  };

  // A line's actions without a long press (R4-11): a screen reader offers them on the line, and
  // the web shows ··· beside its time (a mouse does not hold).
  const web = Platform.OS === 'web';
  const mineActions = [{ name: 'unsay', label: t('dm.unsay') }];
  const theirActions = (l: DmLine) => [{ name: 'report', label: t('posts.report') }, ...(blockWith(l) ? [{ name: 'block', label: t('block.do') }] : [])];
  const onTheirAction = (l: DmLine) => (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'report') reporting.ask('dm_message', String(l.id), whoFor(l));
    const block = e.nativeEvent.actionName === 'block' ? blockWith(l) : null;
    if (block) askBlock(block);
  };

  return (
    <View style={styles.root}>
      <StatusBar style={barStyle} />
      <View style={styles.band}>
        <Pressable onPress={openProfile} disabled={!head?.handle} accessibilityRole={head?.handle ? 'button' : undefined} accessibilityLabel={head?.handle ? t('dm.profile.of', { name: shownName }) : undefined} style={styles.titleWrap}>
          <Text style={styles.title} numberOfLines={1}>{name || (head ? t('dm.member') : t('messages.title'))}</Text>
        </Pressable>
        {hasMenu ? (
          <Pressable onPress={headMenu} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('dm.more')} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
            <Text style={styles.moreText}>···</Text>
          </Pressable>
        ) : null}
      </View>
      <KeyboardSafe style={styles.root}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.body}
          scrollEventThrottle={100}
          onScroll={(e) => {
            offset.current = e.nativeEvent.contentOffset.y;
            if (settled.current && offset.current < 80) earlier();
          }}
          onContentSizeChange={(_w, h) => {
            const before = keepFrom.current;
            contentH.current = h;
            // earlier lines went in on top: stay on the line that was being read
            if (before !== null) {
              keepFrom.current = null;
              scroll.current?.scrollTo({ y: offset.current + (h - before), animated: false });
              return;
            }
            scroll.current?.scrollToEnd({ animated: false });
            if (h > 0) settled.current = true;
          }}
        >
          {!lines.length ? <Text style={styles.quiet}>{t('messages.dm.none')}</Text> : null}
          {theirLast ? <Text style={styles.hint}>{t('dm.hold')}</Text> : null}
          {lines.map((l) =>
            l.unsent ? (
              <View key={l.id} style={l.mine ? styles.mineWrap : styles.theirsWrap}>
                <Text style={styles.unsent}>{t('dm.unsent')}</Text>
                <Text style={l.mine ? styles.metaMine : styles.metaSmall}>{time(l.created_at)}</Text>
              </View>
            ) : l.mine ? (
              <Pressable key={l.id} onLongPress={shut ? undefined : () => drop(l)} accessibilityActions={shut ? undefined : mineActions} onAccessibilityAction={() => drop(l)} style={styles.mineWrap}>
                <View style={styles.bubbleMine}>
                  <Text style={[styles.text, styles.onSpot]}>{nightOf(l.body).text}</Text>
                  {nightOf(l.body).slug ? (
                    <Pressable onPress={() => router.push(`/night/${nightOf(l.body).slug}`)} accessibilityRole="button" style={({ pressed }) => [styles.nightBtn, styles.nightBtnOnSpot, pressed && styles.pressed]}>
                      <Text style={[styles.nightBtnText, styles.nightBtnTextOnSpot]}>{t('messages.openNight')} →</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.metaRow}>
                  {web && !shut ? (
                    <Pressable onPress={() => drop(l)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('dm.unsay')} style={({ pressed }) => pressed && styles.pressed}>
                      <Text style={styles.lineMore}>···</Text>
                    </Pressable>
                  ) : null}
                  <Text style={styles.metaMine}>{time(l.created_at)}</Text>
                </View>
              </Pressable>
            ) : (
              <Pressable key={l.id} onLongPress={() => lineMenu(l)} accessibilityActions={theirActions(l)} onAccessibilityAction={onTheirAction(l)} style={styles.theirsWrap}>
                <View style={styles.bubble}>
                  <Text style={styles.text}>{nightOf(l.body).text}</Text>
                  {nightOf(l.body).slug ? (
                    <Pressable onPress={() => router.push(`/night/${nightOf(l.body).slug}`)} accessibilityRole="button" style={({ pressed }) => [styles.nightBtn, pressed && styles.pressed]}>
                      <Text style={styles.nightBtnText}>{t('messages.openNight')} →</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.metaRow}>
                  <Text style={styles.metaSmall}>{time(l.created_at)}</Text>
                  {web ? (
                    <Pressable onPress={() => lineMenu(l)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('dm.line.more')} style={({ pressed }) => pressed && styles.pressed}>
                      <Text style={styles.lineMore}>···</Text>
                    </Pressable>
                  ) : null}
                </View>
              </Pressable>
            ),
          )}
          {waiting.map((w) => (
            <View key={w.id} style={styles.mineWrap}>
              <View style={[styles.bubbleMine, { opacity: 0.5 }]}>
                <Text style={[styles.text, styles.onSpot]}>{nightOf(w.body).text}</Text>
              </View>
              <Text style={styles.metaMine}>{t('offline.waiting')}</Text>
            </View>
          ))}
          <Said text={said} bad />
        </ScrollView>
        {reporting.sheet}
        {shut ? (
          <View style={[styles.input, { paddingBottom: insets.bottom + 18 }]}>
            <Text style={styles.shut}>{t(shut)}</Text>
          </View>
        ) : (
        <View style={[styles.input, { paddingBottom: insets.bottom + 10 }]}>
          <View style={styles.pill}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('groups.chat.say')}
              placeholderTextColor={colors.mute}
              selectionColor={colors.spot}
              maxLength={1000}
              multiline
              style={styles.pillInput}
            />
            <Pressable onPress={send} style={({ pressed }) => [styles.send, !text.trim() && styles.sendOff, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('groups.chat.send')}>
              <Text style={[styles.sendText, styles.onSpot]}>↑</Text>
            </Pressable>
          </View>
        </View>
        )}
      </KeyboardSafe>
      <BackButton lift={70} />
    </View>
  );
}

const styles = StyleSheet.create({
  // words on a red fill stay light whatever the ground does (try/light)
  onSpot: { color: colors.onSpot },
  nightBtn: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.spot },
  nightBtnOnSpot: { backgroundColor: colors.onSpot },
  nightBtnText: { fontFamily: fonts.medium, fontSize: 13, color: colors.onSpot },
  nightBtnTextOnSpot: { color: colors.spot },
  root: { flex: 1, backgroundColor: colors.ink },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: brand.top + 40, backgroundColor: colors.ink, zIndex: 2 },
  titleWrap: { position: 'absolute', top: brand.top, left: brand.left + 40, right: brand.left + 40 },
  title: { textAlign: 'center', fontFamily: fonts.medium, fontSize: brand.smallSize, letterSpacing: -0.3, color: colors.paper },
  more: { position: 'absolute', top: brand.top - 4, right: brand.left, paddingHorizontal: 6 },
  moreText: { fontFamily: fonts.medium, fontSize: 18, letterSpacing: 1, color: colors.paper },
  hint: { fontFamily: fonts.regular, fontSize: 11, color: colors.meta, textAlign: 'center' },
  unsent: { fontFamily: fonts.regular, fontSize: 13, color: colors.mute, borderWidth: 1, borderColor: colors.ink3, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 8 },
  shut: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, color: colors.mute, textAlign: 'center', paddingVertical: 8 },
  body: { paddingTop: brand.top + 52, paddingHorizontal: brand.left, paddingBottom: 16, gap: 12 },
  quiet: { fontFamily: fonts.regular, fontSize: 13, color: colors.mute, textAlign: 'center', marginTop: 40 },
  theirsWrap: { alignSelf: 'flex-start', gap: 3, maxWidth: '80%' },
  bubble: { alignSelf: 'flex-start', backgroundColor: colors.ink3, borderRadius: 18, borderBottomLeftRadius: 5, paddingHorizontal: 13, paddingVertical: 9 },
  mineWrap: { alignSelf: 'flex-end', alignItems: 'flex-end', gap: 3, maxWidth: '80%' },
  bubbleMine: { backgroundColor: colors.spot, borderRadius: 18, borderBottomRightRadius: 5, paddingHorizontal: 13, paddingVertical: 9 },
  metaSmall: { fontFamily: fonts.regular, fontSize: 10, color: colors.meta, marginLeft: 4 },
  metaMine: { fontFamily: fonts.regular, fontSize: 10, color: colors.meta, marginRight: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lineMore: { fontFamily: fonts.medium, fontSize: 12, letterSpacing: 1, color: colors.meta },
  text: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.paper },
  input: { paddingHorizontal: 10, paddingTop: 8, backgroundColor: colors.ink },
  pill: { flexDirection: 'row', alignItems: 'flex-end', minHeight: 46, borderRadius: 23, borderWidth: 1, borderColor: colors.ink3, paddingLeft: 16, paddingRight: 5, paddingVertical: 5 },
  pillInput: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: colors.paper, maxHeight: 110, paddingTop: 8, paddingBottom: 8 },
  send: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.spot, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
  sendText: { fontFamily: fonts.semibold, fontSize: 18, color: colors.paper },
  pressed: { opacity: 0.6 },
});

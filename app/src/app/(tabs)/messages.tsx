import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, SlideInDown } from 'react-native-reanimated';
import Scrim from '@/components/Scrim';
import KeyboardSafe from '@/components/KeyboardSafe';
import PullDownScroll from '@/components/PullDownScroll';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '@/components/Button';
import SoundCorner from '@/components/SoundCorner';
import StoryStrip from '@/components/StoryStrip';
import Tips from '@/components/Tips';
import Svg, { Path } from 'react-native-svg';
import { useAuth } from '@/auth/AuthContext';
import { friendsLive, type LiveFriend } from '@/data/checkin';
import { inbox, type Dm, type Inbox } from '@/data/messages';
import { peek, remember, useShelf } from '@/lib/offline';
import { dmArchive, dmShelf, dmStart, why, type DmThread } from '@/data/dms';
import { friendsList, type FriendRow } from '@/data/friends';
import { friendPhotos, usePhoto } from '@/data/photo';
import { Face } from '@/components/Avatar';
import Input from '@/components/Input';
import { useRefreshOnFocus } from '@/hooks/useRefresh';
import { useTabBarSpace } from '@/components/TabBar';
import { upperData, useLang } from '@/i18n';
import { colors, fonts, radius, barStyle, paperTint } from '@/theme/tokens';
import { brand } from '@/theme/layout';
import PeopleMap, { fitScale } from '@/components/PeopleMap';
import { peopleMap, type MapData } from '@/data/peopleMap';
import { layout as mapLayout } from '@/lib/islands';
import { usePullRefresh } from '@/components/Refresh';
import { STORIES_ON } from '@/content/flags';


// Messages, a tab of its own since 12.10.2026 (design B in prototypes/messages-page.html;
// it was /rooms, which now redirects here). Stories on top. Then two tabs: tonight — your direct conversations,
// the friends who are out right now first with a red ring and where they are — and
// people — find someone (name or @handle), the requests waiting for you, your people as
// faces, who to add. Only direct messages live here since 12.10.2026: the group chats
// are in the groups (connect) and a night's room is on its night page.
export default function MessagesScreen() {
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const refresh = usePullRefresh(undefined, brand.top + 44);
  const tabSpace = useTabBarSpace();
  const { t, up } = useLang();
  const tick = useRefreshOnFocus('cards');
  useShelf('dms'); // redraws when a refresh lands on the shelf
  const shelved = peek<Inbox>('dms', 'inbox')?.dms ?? null;
  const [fresh, setDms] = useState<Dm[] | null>(null);
  const dms = fresh ?? shelved;
  const [live, setLive] = useState<LiveFriend[]>([]);
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [photos, setPhotos] = useState<Map<string, string>>(new Map());
  // The new-conversation sheet: your confirmed friends, narrowed by what you type.
  const [picking, setPicking] = useState(false);
  const [who, setWho] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const uid = session?.user.id;
  // your people as a map: the card under the stories opens it (app/people-map.tsx)
  const { width } = useWindowDimensions();
  const { photo: myPhoto } = usePhoto();
  const [mapData, setMapData] = useState<MapData | null>(null);
  const mapLay = useMemo(() => (mapData && mapData.nodes.length > 1 ? mapLayout(mapData) : null), [mapData]);
  const liveIds = useMemo(() => new Set(live.map((l) => l.friend_id)), [live]);
  // the conversations you put away (125 dm_shelf), shown under the list when opened; null until
  // the shelf was read once (a database without it never is): no archive is offered then (R4-09)
  const [shelf, setShelf] = useState<DmThread[] | null>(null);
  const [shelfOpen, setShelfOpen] = useState(false);

  // The inbox opens from the phone's copy at once and is refreshed behind it (no "loading" on
  // every visit — owner, 22.10.2026); a refresh that lands on the shelf redraws the list.
  const load = useCallback(() => {
    if (!uid) return;
    remember('dms', 'inbox', inbox, 1, { ttl: 15_000 }).then((i) => setDms(i.dms), () => setDms((d) => d ?? []));
    friendsLive().then(setLive, () => {});
    friendsList().then(setFriends, () => {});
    friendPhotos().then(setPhotos, () => {});
    peopleMap().then(setMapData, () => {});
    // a read that fails keeps what was there
    dmShelf().then((r) => setShelf((cur) => r ?? cur));
  }, [uid]);
  useEffect(load, [load, tick]);

  const pick = (f: FriendRow) => {
    if (!f.handle) return;
    setSaid(null);
    dmStart(f.handle)
      .then((id) => {
        setPicking(false);
        setWho('');
        router.push({ pathname: '/dm/[id]', params: { id, name: (f.display_name ?? f.handle ?? '').toLowerCase() } });
      })
      .catch((e) => setSaid(why(e)));
  };
  const accepted = friends.filter((f) => f.status === 'accepted');
  const requests = friends.filter((f) => f.status === 'pending' && f.direction === 'incoming');
  const q = who.trim().toLowerCase().replace(/^@/, '');
  const shownFriends = accepted.filter((f) => !q || (f.handle ?? '').includes(q) || (f.display_name ?? '').toLowerCase().includes(q));
  const liveOf = (id: string | null) => (id ? live.find((l) => l.friend_id === id) : undefined);
  // Put away or bring back (J-009): a long press on the row asks; only your side moves.
  const shelve = (d: DmThread, away: boolean) =>
    Alert.alert((d.name ?? d.handle ?? t('dm.member')).toLowerCase(), undefined, [
      { text: t('block.keep'), style: 'cancel' },
      {
        text: away ? t('messages.archive') : t('messages.restore'),
        onPress: () =>
          dmArchive(d.id, away).then(
            () => {
              if (away) {
                setDms((cur) => (cur ?? dms ?? []).filter((x) => x.id !== d.id));
                setShelf((cur) => [d, ...(cur ?? [])]);
              } else setShelf((cur) => (cur ?? []).filter((x) => x.id !== d.id));
              load();
            },
            (e) => setSaid(why(e)),
          ),
      },
    ]);
  // Archiving needs the shelf (125): a database without it offers none (R4-09). Besides the
  // long press: a screen reader's action, and ··· on the web, where a mouse does not hold (R4-11).
  const canShelve = shelf !== null;
  const web = Platform.OS === 'web';
  const threadRow = (d: DmThread, away: boolean) => {
    const out = liveOf(d.other_id);
    const photo = d.other_id ? photos.get(d.other_id) : undefined;
    const move = away ? t('messages.archive') : t('messages.restore');
    return (
      <Pressable
        key={d.id}
        onPress={() => router.push({ pathname: '/dm/[id]', params: { id: d.id, name: (d.name ?? d.handle ?? '').toLowerCase() } })}
        onLongPress={canShelve ? () => shelve(d, away) : undefined}
        accessibilityRole="button"
        accessibilityActions={canShelve ? [{ name: 'shelve', label: move }] : undefined}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'shelve' && shelve(d, away)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={[styles.face, out && styles.faceLive]}>
          <Face uri={photo} size={34} />
        </View>
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>{(d.name ?? d.handle ?? t('dm.member')).toLowerCase()}</Text>
          <Text style={[styles.meta, out && styles.metaLive]} numberOfLines={1}>
            {out ? `${up(t('messages.outNow'))} · ${upperData(out.venue_name ?? out.title)}` : d.last_body ? `${d.last_mine ? t('posts.you') + ': ' : ''}${d.last_body}` : t('messages.quiet')}
          </Text>
        </View>
        {d.unread ? <Text style={styles.count}>{d.unread}</Text> : null}
        {canShelve && web ? (
          <Pressable onPress={() => shelve(d, away)} hitSlop={8} accessibilityRole="button" accessibilityLabel={move} style={({ pressed }) => pressed && styles.pressed}>
            <Text style={styles.rowMore}>···</Text>
          </Pressable>
        ) : null}
      </Pressable>
    );
  };
  // what waits unread on the shelf (R4-04): its row says so, as a conversation's row does;
  // push and the tab's count stay quiet for it (K13)
  const shelfUnread = (shelf ?? []).reduce((n, d) => n + (d.unread ?? 0), 0);
  // out right now first, then by the last line
  const threads = [...(dms ?? [])].sort((a, b) => Number(!!liveOf(b.other_id)) - Number(!!liveOf(a.other_id)) || b.last_at.localeCompare(a.last_at));

  return (
    <View style={styles.root}>
      <StatusBar style={barStyle} />
      <PullDownScroll refreshControl={refresh}
        closes={false}
        header={
          <View style={styles.band}>
            <Text style={styles.title}>{t('messages.title')}</Text>
            {/* + adds a story: a post with a photo, shown as a ring on top for a day (owner, 26.10.2026) */}
            {STORIES_ON && session && !session.user.is_anonymous ? (
              <Pressable onPress={() => router.push('/post/new?story=1')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('stories.add')} style={({ pressed }) => [styles.plusWrap, pressed && styles.pressed]}>
                <View style={styles.plus}>
                  <Svg width={16} height={16} viewBox="0 0 16 16">
                    <Path d="M8 2.5v11M2.5 8h11" stroke={colors.ink} strokeWidth={2} strokeLinecap="round" />
                  </Svg>
                </View>
                {/* what the + is for, in the small mono voice under it (owner, 28.10.2026) */}
                <Text style={styles.plusWord} numberOfLines={1}>{t('stories.add')}</Text>
              </Pressable>
            ) : null}
            <SoundCorner />
          </View>
        }
        contentContainerStyle={[styles.body, { paddingBottom: tabSpace + insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* stories: off for the mvp (content/flags.ts) */}
        {STORIES_ON ? (
        <View style={styles.stories}>
          <StoryStrip />
        </View>
        ) : null}

        {session ? (
          <>
            {/* your people as a map (owner, 28.10.2026: design A of prototypes/people-map.html). It took the
                place of the row that folded open faces, search, requests and suggestions: adding someone and
                answering a request live on the map page now. */}
            <Pressable onPress={() => router.push('/people-map')} accessibilityRole="button" accessibilityLabel={t('pmap.card')} style={({ pressed }) => [styles.mapCard, pressed && styles.pressed]}>
              {/* its own clipping box: on Android the card's rounded edge let the scaled faces through (owner, 04.11.2026) */}
              {mapLay ? (
                <View style={styles.mapClip} pointerEvents="none">
                  <PeopleMap layout={mapLay} width={width - brand.left * 2} height={150} photos={photos} live={liveIds} myPhoto={myPhoto} interactive={false} scale={fitScale(mapLay, width - brand.left * 2, 150)} />
                </View>
              ) : null}
              <View style={styles.mapText} pointerEvents="none">
                <View style={styles.text}>
                  <Text style={styles.mapName}>{t('pmap.card')}</Text>
                  <Text style={styles.mapLine} numberOfLines={1}>
                    {up([mapData && mapData.nodes.length > 1 ? t('pmap.line', { n: mapData.nodes.filter((n) => n.w === 1).length, m: mapData.nodes.filter((n) => n.w >= 2).length }) : t('pmap.add'), requests.length ? t('messages.nRequests', { n: requests.length }) : null].filter(Boolean).join(' · '))}
                  </Text>
                </View>
                <View style={styles.mapGo}><Text style={styles.mapGoText}>›</Text></View>
              </View>
            </Pressable>
          </>
        ) : null}

        {!session ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{t('messages.title')}</Text>
            <Text style={styles.note}>{t('messages.new.noFriends')}</Text>
            <View style={styles.cta}>
              <Button label={t('word.signup')} onPress={() => router.push('/signup')} />
            </View>
          </View>
        ) : null}

        {session ? (
          <>
            <Text style={styles.section}>{up(t('messages.conversations'))}</Text>
            <Pressable onPress={() => (setPicking(true), setWho(''))} accessibilityRole="button" style={({ pressed }) => [styles.newRow, pressed && styles.pressed]}>
              <View style={styles.newMark}><Text style={[styles.newPlus, styles.onSpot]}>+</Text></View>
              <Text style={styles.newText}>{t('messages.new')}</Text>
            </Pressable>
            {dms === null ? <Text style={styles.note}>{t('rooms.loading')}</Text> : null}
            {dms && !dms.length ? <Text style={styles.note}>{t('messages.none')}</Text> : null}
            {threads.length ? (
              <View style={styles.panel}>
                <View style={styles.panelIn}>
                  {threads.map((d) => threadRow(d, true))}
                </View>
              </View>
            ) : null}
            {shelf?.length ? (
              <Pressable
                onPress={() => setShelfOpen((o) => !o)}
                accessibilityRole="button"
                accessibilityState={{ expanded: shelfOpen }}
                accessibilityLabel={[`${t('messages.archived')} (${shelf.length})`, shelfUnread ? t('messages.archived.unread', { n: shelfUnread }) : null].filter(Boolean).join(', ')}
                style={({ pressed }) => [styles.newRow, pressed && styles.pressed]}
              >
                <Text style={[styles.shelfText, styles.text]}>{`${t('messages.archived')} (${shelf.length}) ${shelfOpen ? '▴' : '▾'}`}</Text>
                {shelfUnread ? <Text style={styles.count}>{shelfUnread}</Text> : null}
              </Pressable>
            ) : null}
            {shelf?.length && shelfOpen ? (
              <View style={styles.panel}>
                <View style={styles.panelIn}>{shelf.map((d) => threadRow(d, false))}</View>
              </View>
            ) : null}
          </>
        ) : null}


        {said ? <Text style={[styles.note, styles.bad]}>{said}</Text> : null}
      </PullDownScroll>

      {/* Who to write to: a friend, by name. */}
      <Modal visible={picking} animationType="fade" transparent onRequestClose={() => setPicking(false)}>
        <KeyboardSafe style={styles.lift}>
          <Scrim onPress={() => setPicking(false)} />
          <Animated.View entering={SlideInDown.duration(300).easing(Easing.out(Easing.cubic))} style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <Text style={styles.sheetTitle}>{t('messages.new')}</Text>
            <Input value={who} onChangeText={setWho} placeholder={t('messages.new.who')} autoFocus autoCapitalize="none" autoCorrect={false} />
            <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
              {shownFriends.slice(0, 8).map((f) => (
                <Pressable key={f.other_id} onPress={() => pick(f)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <View style={styles.face}><Face uri={photos.get(f.other_id)} size={34} /></View>
                  <View style={styles.text}>
                    <Text style={styles.name} numberOfLines={1}>{(f.display_name ?? f.handle ?? '').toLowerCase()}</Text>
                    <Text style={styles.meta} numberOfLines={1}>@{f.handle}</Text>
                  </View>
                </Pressable>
              ))}
              {!shownFriends.length ? <Text style={styles.note}>{accepted.length ? t('messages.new.none') : t('messages.new.noFriends')}</Text> : null}
              {said ? <Text style={[styles.note, styles.bad]}>{said}</Text> : null}
            </ScrollView>
          </Animated.View>
        </KeyboardSafe>
      </Modal>
      <Tips page="messages" tip={{ title: 'tips.messages.1.t', body: 'tips.messages.1.b', motion: 'chat' }} bottom={tabSpace + 12} />
    </View>
  );
}

const styles = StyleSheet.create({
  mapCard: { marginHorizontal: brand.left, marginTop: 14, marginBottom: 6, height: 150, borderRadius: 22, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.ink3 },
  mapClip: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden', borderRadius: 21 },
  mapText: { position: 'absolute', left: 14, right: 14, bottom: 12, flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  mapName: { fontFamily: fonts.semibold, fontSize: 16, letterSpacing: -0.4, color: colors.paper },
  mapLine: { fontFamily: fonts.jet, fontSize: 9, letterSpacing: 1.1, color: colors.spotText, marginTop: 3 },
  mapGo: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.spot, alignItems: 'center', justifyContent: 'center' },
  mapGoText: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 20, color: colors.onSpot },
  // words on a red fill stay light whatever the ground does (try/light)
  onSpot: { color: colors.onSpot },
  root: { flex: 1, backgroundColor: colors.ink },
  plusWrap: { position: 'absolute', top: brand.top - 4, right: brand.left + 96, alignItems: 'center', zIndex: 3 },
  plus: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  plusWord: { fontFamily: fonts.medium, fontSize: 11, letterSpacing: -0.2, color: colors.mute, marginTop: 4 },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: brand.top + 44, backgroundColor: colors.ink, zIndex: 2 },
  // lineHeight 36, not 32: Inter Tight's g/y/p/ç drop ~6.7 px below the baseline and Android clips a Text to its
  // line box, so at 32 the bottom of the g was cut. top moved up 2 so the baseline stays where it was (owner, 03.12.2026)
  title: { position: 'absolute', top: brand.top - 10, left: brand.left, fontFamily: fonts.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.9, color: colors.paper },
  body: { paddingTop: brand.top + 48, paddingHorizontal: brand.left },
  stories: { marginHorizontal: -brand.left, marginBottom: 6 },
  peopleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.ink3, borderRadius: radius.md, backgroundColor: colors.card },
  stack: { flexDirection: 'row' },
  stackFace: { width: 30, height: 30, borderRadius: 15, overflow: 'hidden', borderWidth: 2, borderColor: colors.card, backgroundColor: colors.ink3, alignItems: 'center', justifyContent: 'center' },
  stackOverlap: { marginLeft: -9 },
  stackLive: { borderColor: colors.spot },
  chev: { width: 24, alignItems: 'center', transform: [{ rotate: '0deg' }] },
  chevOpen: { transform: [{ rotate: '180deg' }] },
  peoplePanel: { marginTop: 8, padding: 12, paddingTop: 4, borderRadius: radius.md, backgroundColor: paperTint(0.04) },
  tab: { paddingHorizontal: 14, height: 32, borderRadius: radius.pill, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.paper },
  tabText: { fontFamily: fonts.medium, fontSize: 13, color: colors.paper },
  tabTextOn: { color: colors.ink },
  note: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.mute, marginTop: 12 },
  empty: { marginTop: 36 },
  emptyTitle: { fontFamily: fonts.medium, fontSize: 22, letterSpacing: -0.5, color: colors.paper },
  cta: { marginTop: 20 },
  section: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.4, color: colors.mute, marginTop: 24 },
  sectionLive: { color: colors.spotText },
  search: { marginTop: 14 },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, paddingVertical: 10 },
  newMark: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.spot, alignItems: 'center', justifyContent: 'center' },
  newPlus: { fontFamily: fonts.medium, fontSize: 20, lineHeight: 22, color: colors.paper },
  newText: { fontFamily: fonts.medium, fontSize: 15, color: colors.paper },
  shelfText: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  rowMore: { fontFamily: fonts.medium, fontSize: 14, letterSpacing: 1, color: colors.meta },
  lift: { flex: 1 },
  sheet: { backgroundColor: colors.ink, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderTopWidth: 1, borderColor: colors.ink3, paddingHorizontal: brand.left, paddingTop: 18, flexShrink: 1, gap: 12 },
  sheetTitle: { fontFamily: fonts.semibold, fontSize: 20, letterSpacing: -0.5, color: colors.paper },
  sheetList: { minHeight: 120, flexShrink: 1 },
  bad: { color: colors.spotText },
  count: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: colors.spot, color: colors.onSpot, fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 22, textAlign: 'center', overflow: 'hidden', marginRight: 8 },
  panel: { borderWidth: 1, borderColor: colors.ink3, borderRadius: radius.md, overflow: 'hidden', marginTop: 8 },
  panelIn: { marginBottom: -1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.ink3 },
  rowLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  face: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink3 },
  faceLive: { borderWidth: 2, borderColor: colors.spot },
  text: { flex: 1, gap: 3 },
  name: { fontFamily: fonts.medium, fontSize: 16, letterSpacing: -0.2, color: colors.paper },
  meta: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.meta },
  metaLive: { color: colors.spotText },
  accept: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.paper, justifyContent: 'center' },
  acceptText: { fontFamily: fonts.medium, fontSize: 12, color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, marginTop: 10 },
  cell: { width: '20%', alignItems: 'center', gap: 5 },
  bigFace: { width: 54, height: 54, borderRadius: 27, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink3 },
  faceAdd: { backgroundColor: 'transparent', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.mute },
  facePlus: { fontFamily: fonts.medium, fontSize: 24, color: colors.mute },
  cellName: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.paper, maxWidth: 80 },
  cellState: { fontFamily: fonts.regular, fontSize: 10, color: colors.meta },
  suggested: { marginTop: 18, gap: 10, paddingRight: brand.left },
});

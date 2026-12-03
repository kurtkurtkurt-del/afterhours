import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { serverText } from '@/lib/serverText';
import Tips from '@/components/Tips';
import { Keyboard, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Svg, { Circle, Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import Storage from 'expo-sqlite/kv-store';
import Deck, { isCard, isSpark, openSpark, sparkCard, type DeckEntry, type DeckHandle, type SparkEntry } from '@/components/Deck';
import { setNightSeq } from '@/lib/nightSeq';
import { FlowClassic, FlowPosters, ViewSwitch, readFlowView, setFlowView, type FlowView, type ViewRow } from '@/components/FlowViews';
import { SparkNone, SparkSearch, matches, sparkHay } from '@/components/SparkSearch';
import { SPARKS, sparkIn, sparkOf, type SparkDayMap } from '@/content/sparks';
import { sparkAnswer, sparkDay, sparkInbox, type SparkInvite } from '@/data/sparks';
import BigPicker from '@/components/BigPicker';
import WhenPicker from '@/components/WhenPicker';
import PlacePicker from '@/components/PlacePicker';
import SoundCorner from '@/components/SoundCorner';
import Pill, { Chevron } from '@/components/Pill';
import { useTabBarSpace } from '@/components/TabBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DeckFriend } from '@/components/CardFace';
import { friendsKept, friendsList, type FriendKept, type FriendRow } from '@/data/friends';
import { friendPhotos } from '@/data/photo';
import { friendsLive, type LiveFriend } from '@/data/checkin';
import { useAuth } from '@/auth/AuthContext';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCities } from '@/data/cities';
import { chooseCity, useHere } from '@/data/here';
import { useTabReset } from '@/hooks/useTabReset';
import { OfflineError, onBackOnline } from '@/lib/offline';
import { typeCounts, useEventTypes } from '@/data/types';
import { fetchDeck, resetSwipes, swipe, unswipe, type Night } from '@/data/deck';
import { aboutFor, type About } from '@/data/about';
import { previewsFor, type Preview } from '@/data/previews';
import { AboutSheet } from '@/components/About';
import { filterWhen, isWhen, whenName, type When } from '@/data/when';
import { upperData, useLang } from '@/i18n';
import { colors, fonts, radius, ground, barStyle } from '@/theme/tokens';
import { pressListen, setFront } from '@/lib/front';
import { brand } from '@/theme/layout';

type Panel = 'tickets' | 'spark';

// Spark panel: only sparks, no ticketed nights. Friends' invites first, then the
// sparks to start yourself (derby, grill, hike), shuffled afresh every deal and every
// visit (owner, 22.10.2026: a different order each time). In a city with its own
// versions (Munich), the cards carry its places.
function sparkDeck(invites: SparkInvite[], seed: number, city: string | null, day: SparkDayMap): DeckEntry[] {
  const out: DeckEntry[] = invites.map((inv): SparkEntry => ({ id: 'invite:' + inv.id, spark: sparkIn(sparkOf(inv.kind), city), invite: inv }));
  // mulberry32: the same seed deals the same order, so a re-render does not reshuffle
  let a = (seed * 2654435761) >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = [...SPARKS];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.forEach((s) => {
    const spark = sparkIn(s, city, day);
    out.push({ id: `spark:${spark.kind}`, spark });
  });
  return out;
}

// Height of the button row under the deck (buttons + the room around them).
const ACTIONS = 92;

// The deck, with city / type / time pickers on top. Keep and let go are saved when signed in.
export default function FlowScreen() {
  const { session } = useAuth();
  const { cities } = useCities();
  const types = useEventTypes();
  const { t, tx, up, lang } = useLang();

  const here = useHere();
  const city = here.city;
  const [type, setType] = useState<string | null>(() => Storage.getItemSync('type'));
  const [when, setWhen] = useState<When | null>(() => {
    const v = Storage.getItemSync('when');
    return isWhen(v) ? v : null;
  });
  const [sheet, setSheet] = useState<'city' | 'type' | 'when' | null>(null);
  const [panel, setPanel] = useState<Panel>(() => (['spark', 'scene'].includes(Storage.getItemSync('panel') ?? '') ? 'spark' : 'tickets')); // 'scene' was its first name
  // nights per type in this city, for the type picker
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const deck = useRef<DeckHandle>(null);
  const tabSpace = useTabBarSpace();
  const insets = useSafeAreaInsets();
  const [swiped, setSwiped] = useState(0);
  // /flow?panel=spark (the "start sparking" tile on your page) opens the spark panel; the
  // param is cleared so a later visit keeps whatever panel was picked by hand.
  const asked = useLocalSearchParams<{ panel?: string }>().panel;
  useFocusEffect(
    useCallback(() => {
      if (asked !== 'spark') return;
      router.setParams({ panel: undefined });
      if (panel === 'spark') return;
      setSwiped(0);
      setPanel('spark');
      Storage.setItemSync('panel', 'spark');
    }, [asked, panel]),
  );
  // swipe · classic · poster (owner, 28.10.2026): the same nights as a deck, a list by day or a
  // wall of posters; the phone remembers the last one, for the tickets and the spark panel alike.
  const [view, setView] = useState<FlowView>(readFlowView);
  const pickView = (v: FlowView) => {
    Keyboard.dismiss(); // the deck has no search field to keep the keyboard for
    setView(v);
    setFlowView(v);
  };
  // the onboarding may have chosen while this tab was already mounted
  useFocusEffect(useCallback(() => setView(readFlowView()), []));
  // What is typed in the search on top of the spark list and wall. It stays while you open a
  // spark and come back, and while you change between list and wall; switching to tickets or
  // tapping the flow tab again empties it.
  const [find, setFind] = useState('');
  // leaving the page puts the keyboard away (the field may still have it)
  useFocusEffect(useCallback(() => () => Keyboard.dismiss(), []));
  // kept from the list or the wall (a heart is a swipe right; a second tap takes it back)
  const [listKept, setListKept] = useState<Set<string>>(new Set());
  // Bottom edge of the picker chip; the poster starts below it (the chip wraps in Turkish).
  const [headBottom, setHeadBottom] = useState(0);
  const [reloads, setReloads] = useState(() => Math.floor(Math.random() * 1_000_000)); // a fresh spark order every visit
  // Back online: retry if the deck is empty or never loaded (a dealt deck is left alone).
  const failed = useRef(false);
  useEffect(() => onBackOnline(() => failed.current && setReloads((n) => n + 1)), []);
  // Tapping the tab again closes the picker and deals the deck from the start.
  useTabReset('flow', () => {
    setSheet(null);
    setFind('');
    Keyboard.dismiss();
    setSwiped(0);
    setReloads((n) => n + 1);
  });

  // The result is stored with the selection it belongs to, so a changed selection
  // reads as loading without an explicit reset.
  const key = `${city}/${type}/${session?.user.id ?? ''}/${reloads}`;
  const [result, setResult] = useState<{ key: string; rows: Night[] | null; error: string | null }>({ key: '', rows: null, error: null });
  const error = result.key === key ? result.error : null;

  // The night agent's words for the day (98_spark_days.sql), per city.
  const [day, setDay] = useState<{ city: string | null; map: SparkDayMap }>({ city: '', map: {} });
  useEffect(() => {
    let live = true;
    sparkDay(city).then((map) => live && setDay({ city, map }));
    return () => {
      live = false;
    };
  }, [city, reloads]);
  // Invites from friends (spark panel only, signed in only).
  const [invites, setInvites] = useState<{ key: string; list: SparkInvite[] }>({ key: '', list: [] });
  // "who is this?": the texts for the nights in this deck, and the one open in the sheet.
  const [abouts, setAbouts] = useState<Map<string, About>>(new Map());
  const [reading, setReading] = useState<About | null>(null);
  // listen to the artist: the previews for the nights in this deck
  const [previews, setPreviews] = useState<Map<string, Preview>>(new Map());
  useEffect(() => {
    const ids = result.rows?.map((n) => n.id) ?? [];
    let live = true;
    aboutFor(ids, lang).then((m) => live && setAbouts(m));
    previewsFor(ids).then((m) => live && setPreviews(m));
    return () => {
      live = false;
    };
  }, [result.rows, lang]);
  useEffect(() => {
    if (panel !== 'spark' || !session) return;
    let live = true;
    // a failed read (offline, a stale session) must not leave the panel blank: no invites, then
    sparkInbox().then((list) => live && setInvites({ key, list }), () => live && setInvites({ key, list: [] }));
    return () => {
      live = false;
    };
  }, [panel, session, key]);
  const signedIn = !!session;
  const nights = useMemo<DeckEntry[] | null>(() => {
    if (panel === 'spark') {
      if (signedIn && invites.key !== key) return null; // wait for the inbox so invites land on top
      if (day.city !== city) return null; // wait for the day's words, so the cards do not change under the thumb
      return sparkDeck(invites.key === key ? invites.list : [], reloads, city, day.map);
    }
    return result.key === key && result.rows ? filterWhen(result.rows, when) : null;
  }, [result, key, when, panel, signedIn, invites, reloads, city, day]);

  // While a fresh deal is on its way (a new key: the city re-detected, the session arriving,
  // the tab pressed again), the last dealt deck of this panel stays on screen instead of a
  // blank page (owner, 26.10.2026: "the first tap on flow shows an empty page").
  const [last, setLast] = useState<{ panel: Panel; city: string | null; list: DeckEntry[] } | null>(null);
  useEffect(() => {
    if (nights) setLast({ panel, city, list: nights }); // eslint-disable-line react-hooks/set-state-in-effect -- remembers the last deal
  }, [nights, panel, city]);
  const shown = nights ?? (last && last.panel === panel && last.city === city ? last.list : null);
  // the words each spark is found by, in the app's language and in English (components/SparkSearch.tsx)
  const hays = useMemo(() => new Map((shown ?? []).flatMap((e) => (isSpark(e) ? [[e.id, sparkHay(e, lang)] as const] : []))), [shown, lang]);
  const searching = panel === 'spark' && view !== 'swipe';
  const query = searching ? find.trim() : '';
  useEffect(() => {
    let cancelled = false;
    // Time filtering is client-side: fetch wider, filter here.
    fetchDeck(city, type, 120)
      .then((rows) => {
        failed.current = rows.length === 0;
        if (!cancelled) setResult({ key, rows, error: null });
      })
      .catch((e) => {
        failed.current = true;
        if (!cancelled) setResult({ key, rows: null, error: e instanceof OfflineError ? 'offline' : serverText(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [city, type, key]);

  useEffect(() => {
    let live = true;
    typeCounts(city).then((c) => live && setCounts(c), () => live && setCounts(null));
    return () => {
      live = false;
    };
  }, [city]);

  // Nights your friends kept: squares in the caption, live friends in red.
  const [fk, setFk] = useState<FriendKept[]>([]);
  const [liveIds, setLiveIds] = useState<Set<string>>(new Set());
  // who is who: a handle to the friend's name and photo (the round faces on the card)
  const [people, setPeople] = useState<{ rows: FriendRow[]; photos: Map<string, string> }>({ rows: [], photos: new Map() });
  useEffect(() => {
    if (!session) return;
    let live = true;
    Promise.all([friendsList().catch(() => [] as FriendRow[]), friendPhotos().catch(() => new Map<string, string>())]).then(([rows, photos]) => live && setPeople({ rows, photos }));
    return () => {
      live = false;
    };
  }, [session, reloads]);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    Promise.all([friendsKept(200).catch(() => [] as FriendKept[]), friendsLive().catch(() => [] as LiveFriend[])]).then(([k, l]) => {
      if (cancelled) return;
      setFk(k);
      setLiveIds(new Set(l.map((x) => (x.handle ?? x.display_name ?? '').toLowerCase())));
    });
    return () => {
      cancelled = true;
    };
  }, [session, reloads]);
  const friendsOf = useMemo(() => {
    const byName = new Map<string, FriendRow>();
    people.rows.forEach((r) => {
      if (r.handle) byName.set(r.handle.toLowerCase(), r);
      if (r.display_name) byName.set(r.display_name.toLowerCase(), r);
    });
    const by = new Map<string, DeckFriend[]>();
    fk.forEach((k) => {
      const name = k.friend.toLowerCase();
      const list = by.get(k.id) ?? [];
      const row = byName.get(name);
      if (!list.some((f) => f.name === name))
        list.push({ name, live: liveIds.has(name), shown: (row?.display_name ?? row?.handle ?? name).toLowerCase(), photo: row ? (people.photos.get(row.other_id) ?? null) : null });
      by.set(k.id, list);
    });
    return (n: Night) => by.get(n.id) ?? [];
  }, [fk, liveIds, people]);

  const onSwipe = useCallback(
    (entry: DeckEntry, direction: 'left' | 'right') => {
      setSwiped((n) => n + 1);
      if (isSpark(entry)) {
        // a friend's invite: right = in, left = out. A spark: right opens its page, where "create it" is.
        if (entry.invite) {
          if (session) sparkAnswer(entry.invite.id, direction === 'right' ? 'in' : 'out').catch(() => {});
        } else if (direction === 'right') openSpark(entry);
        return;
      }
      if (session && !isCard(entry)) swipe(entry.slug, direction).catch(() => {}); // guests just move on
    },
    [session],
  );
  // The card on top, for the computer's sides (lib/front.ts); a spark or a drawn card has no
  // photo of its own there, so the sides keep the last night.
  const topRef = useRef<Night | null>(null);
  const onTop = useCallback(
    (entry: DeckEntry | undefined) => {
      if (!entry || isSpark(entry) || isCard(entry)) return;
      topRef.current = entry;
      setFront({ id: entry.id, slug: entry.slug, title: entry.title, venue: entry.venue_name, photo: entry.image_url, ticketUrl: entry.ticket_url, city: entry.city_slug, about: abouts.get(entry.id) ?? null, preview: previews.get(entry.id) ?? null });
    },
    [abouts, previews],
  );
  useEffect(() => {
    if (topRef.current) onTop(topRef.current);
  }, [abouts, previews, onTop]);
  // On a computer: ← let go, → keep, ↑ ticket, ↓ details, space listen, z undo (the sides
  // show the keys). Only while the flow is the open page and nothing is being typed.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      const down = (e: KeyboardEvent) => {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const n = topRef.current;
        if (e.key === 'ArrowLeft') deck.current?.swipe('left');
        else if (e.key === 'ArrowRight') deck.current?.swipe('right');
        else if (e.key === 'z' || e.key === 'Z') deck.current?.undo();
        else if (e.key === 'ArrowDown' && n?.slug) router.push(`/night/${n.slug}`);
        else if (e.key === 'ArrowUp' && n) {
          if (n.ticket_url) Linking.openURL(n.ticket_url).catch(() => {});
          else router.push(`/night/${n.slug}`);
        }
        else if (e.key === ' ') pressListen();
        else return;
        e.preventDefault();
      };
      window.addEventListener('keydown', down);
      return () => window.removeEventListener('keydown', down);
    }, []),
  );
  const onUndo = useCallback(
    (entry: DeckEntry) => {
      setSwiped((n) => Math.max(0, n - 1));
      if (isSpark(entry)) {
        if (entry.invite && session) sparkAnswer(entry.invite.id, 'waiting').catch(() => {});
        return;
      }
      if (session && !isCard(entry)) unswipe(entry.id, entry.slug).catch(() => {});
    },
    [session],
  );
  const pickPanel = (p: Panel) => {
    if (p === panel) return;
    setSwiped(0);
    setFind('');
    Keyboard.dismiss();
    setPanel(p);
    Storage.setItemSync('panel', p);
  };
  const onReset = useCallback(() => {
    setSwiped(0);
    // The spark panel only deals its sparks again; the ticket swipes are left alone.
    if (panel === 'spark') return setReloads((n) => n + 1);
    (session ? resetSwipes() : Promise.resolve()).catch(() => {}).then(() => setReloads((n) => n + 1));
  }, [session, panel]);

  const pickCity = (id: string) => {
    const v = id === '*' ? null : id;
    setSwiped(0);
    chooseCity(v, v ? (cities.find((c) => c.id === v)?.name ?? v) : null);
  };
  const pickType = (id: string) => {
    const v = id === '*' ? null : id;
    setSwiped(0);
    setType(v);
    if (v) Storage.setItemSync('type', v);
    else Storage.removeItemSync('type');
  };

  const pickWhen = (v: When | null) => {
    setSwiped(0);
    setWhen(v);
    if (v) Storage.setItemSync('when', v);
    else Storage.removeItemSync('when');
  };

  const cityLabel = city ? (cities.find((c) => c.id === city)?.name ?? here.name ?? city) : t('filter.everywhere');
  const typeLabel = type ? tx('type.' + type, types.find((ty) => ty.id === type)?.label ?? type) : t('type.all');
  const whenLabel = when ? whenName(when, tx) : t('when.any');

  return (
    <View style={styles.root}>
      <StatusBar style={barStyle} />
      {/* Where, big; under it tickets · spark; under that, on tickets, what and when. */}
      <View pointerEvents="box-none" style={[styles.head, { top: Math.max(brand.top, insets.top + 24) - 8 }]} onLayout={(e) => setHeadBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>
        <Pressable onPress={() => setSheet('city')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('filter.where')} style={({ pressed }) => [styles.city, pressed && styles.pressed]}>
          <Svg width={14} height={18} viewBox="0 0 14 18">
            <Path d="M7 17s6-5.6 6-10A6 6 0 0 0 1 7c0 4.4 6 10 6 10Z" fill={colors.spot} />
            <Circle cx={7} cy={7} r={2.2} fill={colors.ink} />
          </Svg>
          <Text style={styles.cityText} numberOfLines={1}>{cityLabel}</Text>
          <Chevron color={colors.paper} />
        </Pressable>
        <View style={[styles.pills, styles.switchRow]}>
          <Pressable onPress={() => router.push('/make')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('make.title')} style={({ pressed }) => [styles.plus, pressed && styles.pressed]}>
            <Svg width={16} height={16} viewBox="0 0 16 16">
              <Path d="M8 2.5v11M2.5 8h11" stroke={colors.ink} strokeWidth={2} strokeLinecap="round" />
            </Svg>
          </Pressable>
          <View style={styles.panels} accessibilityRole="tablist">
            {(['tickets', 'spark'] as const).map((p) => (
              <Pressable key={p} onPress={() => pickPanel(p)} hitSlop={4} accessibilityRole="tab" accessibilityState={{ selected: panel === p }} style={[styles.panel, panel === p && styles.panelOn]}>
                {p === 'spark' ? <View style={[styles.panelDot, panel === p && styles.panelDotOn]} /> : null}
                <Text style={[styles.panelText, panel === p && styles.panelTextOn]}>{t(p === 'tickets' ? 'flow.tickets' : 'flow.spark')}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {panel === 'spark' ? (
          <View style={styles.pills}>
            <ViewSwitch value={view} onChange={pickView} />
          </View>
        ) : null}
        {panel === 'tickets' ? (
          <View style={styles.pills}>
            <Pill label={typeLabel} active={!!type} onPress={() => setSheet('type')} a11y={t('filter.what')} />
            <Pill label={whenLabel} active={!!when} onPress={() => setSheet('when')} a11y={t('filter.when')} />
            <ViewSwitch value={view} onChange={pickView} />
          </View>
        ) : null}
      </View>
      <SoundCorner />

      <View style={styles.stage}>
        {error && panel === 'tickets' ? (
          <Text style={styles.note}>{error === 'offline' ? up(t('offline.empty')) : upperData(error)}</Text>
        ) : shown && view !== 'swipe' ? (
          (() => {
            const toggle = (id: string, on: boolean) => setListKept((k) => { const next = new Set(k); if (on) next.delete(id); else next.add(id); return next; });
            const rows: ViewRow[] = shown.flatMap((e): ViewRow[] => {
              if (isCard(e)) return [];
              if (isSpark(e)) {
                if (query && !matches(hays.get(e.id) ?? '', query)) return [];
                // a spark: the heart says "in" to a friend's invite (again: taken back); a suggestion opens its page
                const c = sparkCard(e, t, lang);
                const on = listKept.has(e.id);
                return [{ id: e.id, title: c.title, place: c.venue, startsAt: c.startsAt, local: e.spark.thumb, meta: c.note ?? c.kind, friends: [], gold: true, kept: on, open: () => openSpark(e),
                  keep: () => { if (!e.invite) return openSpark(e); toggle(e.id, on); if (session) sparkAnswer(e.invite.id, on ? 'waiting' : 'in').catch(() => {}); } }];
              }
              const n = e as Night, on = listKept.has(n.id);
              return [{ id: n.id, title: n.title, place: n.venue_name, startsAt: n.starts_at, night: n, meta: n.type_name, friends: friendsOf(n), kept: on, open: () => router.push(`/night/${n.slug}`),
                keep: () => { toggle(n.id, on); if (session) (on ? unswipe(n.id, n.slug) : swipe(n.slug, 'right')).catch(() => {}); } }];
            });
            // opening a night remembers the list's order, so its page can swipe to the next one
            const slugs = rows.flatMap((r) => (r.night ? [r.night.slug] : []));
            rows.forEach((r) => { if (r.night) { const go = r.open; r.open = () => { setNightSeq(slugs); go(); }; } });
            // The list and the wall scroll in their own box that starts under the head, so rows
            // never pass under the city, the switch or the pills (nor the status bar); a short
            // fade from the ground softens the edge they slide out at.
            // On the spark side a search field sits on top of that box, under the head and above
            // the scrolling part, so it stays at hand in a long list and never covers the head.
            const props = { rows, top: LIST_FADE, bottom: tabSpace + 24, empty: query ? <SparkNone /> : null };
            return (
              <View style={[styles.listBox, { top: headBottom || Math.max(brand.top, insets.top + 24) + 30 }]}>
                {searching ? (
                  <View style={styles.findRow}>
                    <SparkSearch value={find} onChange={setFind} />
                  </View>
                ) : null}
                <View style={styles.listIn}>
                  {view === 'classic' ? <FlowClassic {...props} /> : <FlowPosters {...props} />}
                  <LinearGradient colors={[ground(1), ground(0)]} style={styles.listFade} pointerEvents="none" />
                </View>
              </View>
            );
          })()
        ) : shown ? (
          <Deck ref={deck} key={`${panel}/${city}/${type}/${when}/${reloads}`} nights={shown} friendsOf={friendsOf} bottom={tabSpace + ACTIONS} top={(headBottom || Math.max(brand.top, insets.top + 24) + 30) + 14} onSwipe={onSwipe} onUndo={onUndo} onReset={onReset} onTop={onTop} listed={panel === 'tickets' && counts ? Object.values(counts).reduce((a, n) => a + n, 0) : 0} hasAbout={(e) => abouts.has(e.id)} onAbout={(e) => setReading(abouts.get(e.id) ?? null)} previewOf={(e) => previews.get(e.id)} />
        ) : (
          <Text style={styles.note}>{up(t('flow.loading'))}</Text>
        )}

        {/* Under the card, with room around them: let go, undo, keep. The same as a swipe. */}
        {shown && shown.length > swiped && view === 'swipe' ? (
          <View style={[styles.actions, { bottom: tabSpace + 14 }]}>
            <Pressable onPress={() => deck.current?.swipe('left')} accessibilityRole="button" accessibilityLabel={t('word.letgo')} style={({ pressed }) => [styles.act, pressed && styles.pressed]}>
              <Svg width={22} height={22} viewBox="0 0 22 22">
                <Path d="M5 5l12 12M17 5L5 17" stroke={colors.paper} strokeWidth={2} strokeLinecap="round" />
              </Svg>
            </Pressable>
            <Pressable onPress={() => deck.current?.undo()} disabled={swiped === 0} accessibilityRole="button" accessibilityLabel={t('flow.undo')} style={({ pressed }) => [styles.act, styles.actSmall, swiped === 0 && styles.actOff, pressed && styles.pressed]}>
              <Svg width={18} height={18} viewBox="0 0 14 14">
                <Path d="M5 3 2 6l3 3M2 6h6.5a3.5 3.5 0 0 1 0 7H6" stroke={colors.paper} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </Svg>
            </Pressable>
            <Pressable onPress={() => deck.current?.swipe('right')} accessibilityRole="button" accessibilityLabel={t('word.keep')} style={({ pressed }) => [styles.act, styles.actKeep, pressed && styles.pressed]}>
              <Svg width={24} height={24} viewBox="0 0 24 24">
                <Path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" fill={colors.paper} />
              </Svg>
            </Pressable>
          </View>
        ) : null}
      </View>

      <PlacePicker open={sheet === 'city'} cities={cities} selected={city} onSelect={(id) => pickCity(id ?? '*')} onClose={() => setSheet(null)} />
      <BigPicker
        open={sheet === 'type'}
        title={t('filter.what')}
        options={[
          { id: '*', label: t('type.all'), count: counts ? Object.values(counts).reduce((a, n) => a + n, 0) : undefined },
          ...types.map((ty) => ({ id: ty.id, label: tx('type.' + ty.id, ty.label), count: counts ? (counts[ty.id] ?? 0) : undefined })),
        ]}
        selected={type ?? '*'}
        onSelect={pickType}
        onClose={() => setSheet(null)}
      />
      <AboutSheet
        about={reading}
        onClose={() => setReading(null)}
        onKeep={() => {
          // Close first, then throw the card right, so the keep animation is seen.
          setReading(null);
          setTimeout(() => deck.current?.swipe('right'), 280);
        }}
      />
      <WhenPicker open={sheet === 'when'} rows={result.key === key && result.rows ? result.rows : []} selected={when} onSelect={pickWhen} onClose={() => setSheet(null)} />
      <Tips page="flow" tip={{ title: 'tips.flow.1.t', body: 'tips.flow.1.b', motion: 'swipe' }} bottom={tabSpace + 92} />
    </View>
  );
}

// gap between the head and the first row of the list / wall, and the fade over it
const LIST_FADE = 10;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  // Ink pill so the pickers stay legible over the photo.
  head: { position: 'absolute', left: brand.left, right: brand.left, zIndex: 1 },
  city: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '72%' },
  cityText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 26, lineHeight: 30, letterSpacing: -0.8, color: colors.paper, textShadowColor: ground(0.6), textShadowRadius: 8 },
  pills: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  pressed: { opacity: 0.6 },
  // tickets · spark: a lighter track than the filter pills, so it reads on the dark top
  // the switch in the middle; the + on the right of the same row
  switchRow: { marginTop: 4, justifyContent: 'center' },
  plus: { position: 'absolute', right: 0, width: 34, height: 34, borderRadius: 17, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  panels: { flexDirection: 'row', height: 34, padding: 3, borderRadius: radius.pill, backgroundColor: colors.ink3, borderWidth: 1, borderColor: '#4a4640' },
  panel: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: radius.pill },
  panelOn: { backgroundColor: colors.paper },
  panelDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.spot },
  panelDotOn: { backgroundColor: colors.spot },
  panelText: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.paper, opacity: 0.75 },
  panelTextOn: { color: colors.ink, opacity: 1 },
  actions: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 28 },
  act: { width: 60, height: 60, borderRadius: 30, borderWidth: 1, borderColor: colors.ink3, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  actSmall: { width: 46, height: 46, borderRadius: 23 },
  actOff: { opacity: 0.35 },
  actKeep: { backgroundColor: colors.spot, borderColor: colors.spot },
  stage: { flex: 1 },
  listBox: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  findRow: { paddingTop: LIST_FADE + 2 },
  listIn: { flex: 1, overflow: 'hidden' },
  listFade: { position: 'absolute', top: 0, left: 0, right: 0, height: LIST_FADE },
  note: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.4, color: colors.mute, textAlign: 'center', marginTop: 40 },
});

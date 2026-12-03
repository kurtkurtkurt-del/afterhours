import { useEffect, useRef, useState, useMemo } from 'react';
import Tips from '@/components/Tips';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Storage from 'expo-sqlite/kv-store';
import AfterhoursCard from '@/components/AfterhoursCard';
import Icon from '@/components/Icon';
import LinkMarks from '@/components/LinkMarks';
import PickerSheet from '@/components/PickerSheet';
import ProfileCounts from '@/components/ProfileCounts';
import Sleeve, { recordFor, recordThumb } from '@/components/Sleeve';
import { RECORDS } from '@/content/records';
import { ALL_CITY_RECORDS, CARDS_ON, ROOMS_ON } from '@/content/flags';
import { useCities } from '@/data/cities';
import Scrim from '@/components/Scrim';
import SoundCorner from '@/components/SoundCorner';
import { TAB_BAR_SPACE, useTabBarSpace } from '@/components/TabBar';
import { useAuth } from '@/auth/AuthContext';
import { usePhoto } from '@/data/photo';
import { useProfile, useProfileExtra } from '@/data/profile';
import { kept } from '@/data/friends';
import { sparkMine, type MySpark } from '@/data/sparks';
import { ticketsMine } from '@/data/tickets';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { dayLabel } from '@/data/when';
import type { Night } from '@/data/deck';
import { sparkOf } from '@/content/sparks';
import { collection as sampleCards } from '@/content/collection';
import { SAMPLES } from '@/content/samples';
import { cardSounds, myCards, toCardData, type CardRow, type CardSound } from '@/data/checkin';
import { useRefreshOnFocus } from '@/hooks/useRefresh';
import { isStaff, useRole } from '@/data/staff';
import { useRunsVenues } from '@/data/venues';
import { useTabReset } from '@/hooks/useTabReset';
import type { NightCardData } from '@/content/cardsgen';
import { upperData, useLang } from '@/i18n';
import { colors, fonts, radius, ground, barStyle, scrim } from '@/theme/tokens';
import { brand } from '@/theme/layout';
import NightThumb from '@/components/NightThumb';
import { usePullRefresh } from '@/components/Refresh';
const RECORD = require('../../../assets/record/record.webp');

// Card width as a share of the screen; each card leaves this much of the previous one visible.
const CARD = 0.39;
const STEP = 0.42;

function distinct(list: (string | null | undefined)[]) {
  return new Set(list.filter(Boolean).map((c) => String(c).toLowerCase())).size;
}

// Account, the same record sleeve as someone else's profile: your photo as the cover
// with the record behind it, your bio, your links as small marks, an edit button, then
// your collection, placed so the first screen ends halfway down the cards. Sign-out and
// everything else lives in settings. The page then goes on downwards on paper: the
// nights coming up, the sparks you started, your cities.
export default function AccountScreen() {
  const tabSpace = useTabBarSpace();
  const { session, isAnonymous } = useAuth();
  const staff = isStaff(useRole());
  const runs = useRunsVenues(null, !session || isAnonymous);
  const { t, tn, up } = useLang();
  const insets = useSafeAreaInsets();
  const refresh = usePullRefresh();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState<number | null>(null);
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const { photo, choose, remove, broken } = usePhoto();
  const [sheet, setSheet] = useState(false);
  const strip = useRef<ScrollView>(null);
  const page = useRef<ScrollView>(null);
  useTabReset('account', () => {
    setOpen(null);
    setSheet(false);
    strip.current?.scrollTo({ x: 0, animated: true });
    page.current?.scrollTo({ y: 0, animated: true });
  });
  const [rootH, setRootH] = useState(0);
  const [aboveH, setAboveH] = useState(0);
  const [headH, setHeadH] = useState(0);
  const tick = useRefreshOnFocus('cards', 'kept');
  // Show the new name and city after returning from settings.
  const profile = useProfile(tick);
  const uid = session?.user.id;
  const [sounds, setSounds] = useState<Map<string, CardSound>>(new Map());
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    myCards()
      .then((c) => {
        if (cancelled) return;
        setCards(c);
        cardSounds(c.map((r) => r.slug)).then((m) => !cancelled && setSounds(m));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid, tick]);
  const extra = useProfileExtra(null, tick);
  const [upcoming, setUpcoming] = useState<Night[] | null>(null);
  const [sparks, setSparks] = useState<MySpark[] | null>(null);
  const sparksFirst = !!sparks?.length && upcoming !== null && !upcoming.length;
  const [ticketed, setTicketed] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    kept()
      .then((list) => {
        if (cancelled) return;
        const now = Date.now() - 6 * 3600 * 1000;
        setUpcoming(list.filter((n) => n.starts_at && new Date(n.starts_at).getTime() > now).sort((a, b) => a.starts_at!.localeCompare(b.starts_at!)).slice(0, 4));
      })
      .catch(() => !cancelled && setUpcoming([]));
    sparkMine().then((list) => !cancelled && setSparks(list));
    ticketsMine().then((set) => !cancelled && setTicketed(set), () => {});
    return () => {
      cancelled = true;
    };
  }, [uid, tick]);
  // Real cards; samples (labelled at the top right) when there are none.
  const real = cards && cards.length > 0;
  const samples: NightCardData[] = SAMPLES ? sampleCards : [];
  const collection: NightCardData[] = real ? cards.map((r) => toCardData(r, sounds.get(r.slug))) : samples;
  const cities = real ? distinct(cards.map((c) => c.city_name)) : distinct(samples.map((c) => c.city));

  const name = (profile?.display_name ?? session?.user.email?.split('@')[0] ?? t('account.you')).toLowerCase();
  const handle = profile?.handle ? `@${profile.handle}` : null;
  const city = profile?.city_name ?? Storage.getItemSync('city.name');
  const since = profile ? new Date(profile.created_at) : null;
  const sinceText = since ? t('account.since', { date: `${String(since.getMonth() + 1).padStart(2, '0')}.${String(since.getFullYear()).slice(2)}` }) : null;
  const meta = [city ? upperData(city) : null, handle ? upperData(handle) : null, sinceText ? up(sinceText) : null].filter(Boolean).join(' · ') || up(t('account.notSignedIn'));

  const cardW = Math.round(width * CARD);
  const tileH = Math.round((width - brand.left * 2 - 10) / 2 * 1.1);
  // the cities: the ones you have been to with their counts; in development every city with a record
  const { cities: cityList } = useCities();
  const [recordOpen, setRecordOpen] = useState<[string, number] | null>(null);
  const cityRecords = useMemo<[string, number][]>(() => {
    const count = (names: string[]): [string, number][] => {
      const m = new Map<string, number>();
      names.filter(Boolean).forEach((c) => m.set(c, (m.get(c) ?? 0) + 1));
      return [...m.entries()].sort((x, y) => y[1] - x[1]);
    };
    const been = real ? count(cards.map((c) => (c.city_name ?? '').toLowerCase())) : [];
    if (!ALL_CITY_RECORDS) return been;
    const seen = new Set(been.map(([c]) => c));
    const nameOf = (slug: string) => cityList.find((c) => c.id === slug)?.name ?? slug.replace(/-/g, ' ');
    return [...been, ...Object.keys(RECORDS).map(nameOf).filter((n) => !seen.has(n)).map((n): [string, number] => [n, 0])];
  }, [real, cards, cityList]);
  const cardH = cardW * 1.5;

  // Tapping the poster: straight to the picker without a photo, otherwise a two-option sheet.
  // Opening the picker while the sheet closes froze Android, so close first.
  const tap = () => (photo ? setSheet(true) : choose());
  const picked = (id: string) => setTimeout(() => (id === 'remove' ? remove() : choose()), 320);

  const tabBottom = TAB_BAR_SPACE + insets.bottom;
  // Never taller than the window: on the web the root grows with its content, and the gap
  // below would feed it back (the page ran to 376 000 px).
  const screenH = Math.min(rootH || height, height);
  // Push the collection down until half of its cards fill the bottom of the first screen.
  const gap = aboveH && headH ? Math.max(0, screenH - tabBottom - (aboveH + headH + cardH / 2)) : 0;
  const signedIn = !!session && !isAnonymous;
  const two = (n: number) => String(n).padStart(2, '0');
  // days from today to a night (0 = tonight)
  const daysTo = (iso: string) => Math.max(0, Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000));
  const at = (iso: string | null) => {
    if (!iso) return dayLabel(iso);
    const d = new Date(iso);
    return `${dayLabel(iso)} · ${two(d.getHours())}:${two(d.getMinutes())}`;
  };

  return (
    <View style={styles.root} onLayout={(e) => setRootH(e.nativeEvent.layout.height)}>
      <StatusBar style={barStyle} />
      <ScrollView refreshControl={refresh} ref={page} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: tabBottom }} style={styles.page}>
        <View style={styles.top} onLayout={(e) => setAboveH(e.nativeEvent.layout.height)}>
          <Text style={styles.title} pointerEvents="none">
            {t('account.title')}
          </Text>
          <Pressable onPress={() => router.push('/settings')} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('account.settings')} style={({ pressed }) => [styles.gear, pressed && styles.pressed]}>
            <Icon name="settings" size={20} color={colors.paper} />
          </Pressable>
          {/* The staff panel, beside the gear, for an admin or a community manager. */}
          {staff ? (
            <Pressable onPress={() => router.push('/panel')} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('staff.title')} style={({ pressed }) => [styles.panel, pressed && styles.pressed]}>
              <Icon name="panel" size={20} color={colors.paper} />
            </Pressable>
          ) : null}
          <SoundCorner />

          {/* The sleeve: your photo is the cover (tap to change), the record behind it. */}
          <Sleeve
            width={width - brand.left * 2}
            city={profile?.city_slug ?? city}
            photo={photo}
            name={name}
            meta={meta}
            disc={up(tn('account.nNights', real ? cards.length : 0))}
            onPress={tap}
            onPhotoError={() => photo && broken(photo)}
            a11y={t('account.photo.a11y')}
            empty={
              <View style={styles.empty}>
                <Icon name="photo" size={30} color={colors.mute} />
                <Text style={styles.emptyTitle}>{t('account.photo')}</Text>
                <Text style={styles.emptyHint}>{t('account.photo.hint')}</Text>
              </View>
            }
          />

          {/* Under the photo: the bio and the longer text, or a nudge to write them. */}
          {runs.length ? <Text style={styles.runs}>{up(t('desk.runs', { rooms: runs.map((r) => `${r.name} · ${r.city_name}`.toLowerCase()).join(', ') }))}</Text> : null}
          {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
          {extra?.about ? <Text style={styles.about}>{extra.about}</Text> : null}
          {signedIn && !profile?.bio && !extra?.about ? (
            <Pressable onPress={() => router.push('/profile')} style={({ pressed }) => pressed && styles.pressed}>
              <Text style={[styles.prompt, styles.promptInk]}>{t('account.about.empty')} ›</Text>
            </Pressable>
          ) : null}

          {/* the links and the two counts share one row (owner, 26.10.2026: a fuller first screen) */}
          <View style={styles.linksRow}>
            <LinkMarks compact links={extra?.links ?? {}} onMissing={signedIn ? () => router.push('/profile') : undefined} />
            {signedIn ? <ProfileCounts compact handle={profile?.handle ?? null} events={profile?.kept_count ?? null} people={profile?.friend_count ?? null} mine /> : null}
          </View>

          {/* coming up and your sparks on the first screen, under you (owner, 26.10.2026) */}
          {signedIn ? (
            <View style={styles.firstUnder}>
              {/* coming up and your sparks: the one with something in it comes first */}
              {sparksFirst ? (
                <>
              <View style={styles.underHead}>
                <Text style={styles.underTitle}>{up(t('account.sparks'))}</Text>
                {sparks?.length ? <Text style={styles.underGold}>{up(tn('account.sparks.open', sparks.length))}</Text> : null}
              </View>
              {sparks === null ? null : sparks.length ? (
                <>
                <View style={styles.pair}>
                  {sparks.slice(0, 2).map((sp) => (
                    <Pressable key={sp.id} onPress={() => router.push(`/spark/${sparkOf(sp.kind).kind}?invite=${sp.id}`)} style={({ pressed }) => [styles.tile, styles.tileGold, { height: tileH }, pressed && styles.pressed]} accessibilityRole="button">
                      <Image source={sparkOf(sp.kind).thumb} style={StyleSheet.absoluteFill} contentFit="cover" />
                      <Text style={[styles.posterDate, styles.posterGold]}>{up(at(sp.starts_at))}</Text>
                      <View style={styles.tileText}>
                        <Text style={styles.tileTitle} numberOfLines={2}>{sp.title.toLowerCase()}</Text>
                        <Text style={[styles.posterMono, styles.goldText]} numberOfLines={1}>{`${sp.going} ${t('spark.in.short')}${sp.place ? ` · ${upperData(sp.place)}` : ''}`}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
                {sparks.slice(2).map((sp, k) => {
                  const quiet = Math.max(0, sp.invited - sp.going - sp.not_going);
                  const total = Math.max(1, sp.invited);
                  return (
                    <Pressable key={sp.id} onPress={() => router.push(`/spark/${sparkOf(sp.kind).kind}?invite=${sp.id}`)} style={({ pressed }) => [styles.spark, pressed && styles.pressed]} accessibilityRole="button">
                      <Image source={sparkOf(sp.kind).thumb} style={styles.sparkPhoto} contentFit="cover" />
                      <View style={styles.sparkText}>
                        <Text style={styles.sparkTitle} numberOfLines={1}>{sp.title.toLowerCase()}</Text>
                        <Text style={styles.sparkMeta} numberOfLines={1}>{up(at(sp.starts_at))}{sp.place ? ` · ${upperData(sp.place)}` : ''}</Text>
                        <View style={styles.bar}>
                          <View style={[styles.barIn, { flex: sp.going / total }]} />
                          <View style={[styles.barOut, { flex: sp.not_going / total }]} />
                          <View style={{ flex: quiet / total }} />
                        </View>
                      </View>
                      <Text style={[styles.answers, k === 0 && styles.underGold]}>{`${sp.going} ${t('spark.in.short')}\n${sp.not_going} ${t('spark.out.short')}`}</Text>
                    </Pressable>
                  );
                })}
                </>
              ) : (
                <StartSpark height={tileH} />
              )}

              <View style={styles.underHead}>
                <Text style={styles.underTitle}>{up(t('account.next'))}</Text>
                {upcoming?.length && upcoming[0].starts_at ? <Text style={styles.underRed}>{up(tn('account.next.in', daysTo(upcoming[0].starts_at)))}</Text> : null}
              </View>
              {upcoming === null ? null : upcoming.length ? (
                <>
                {/* the next two, large, side by side (owner, 22.10.2026: more picture); the rest small */}
                <View style={styles.pair}>
                  {upcoming.slice(0, 2).map((n) => (
                    <Pressable key={n.id} onPress={() => router.push(`/night/${n.slug}`)} style={({ pressed }) => [styles.tile, { height: tileH }, pressed && styles.pressed]} accessibilityRole="button">
                      <NightThumb night={n} />
                      <Text style={styles.posterDate}>{up(at(n.starts_at))}</Text>
                      <View style={styles.tileText}>
                        <Text style={styles.tileTitle} numberOfLines={2}>{n.title.toLowerCase()}</Text>
                        <Text style={[styles.posterMono, ticketed.has(n.slug) && styles.posterRed]} numberOfLines={1}>
                          {ticketed.has(n.slug) ? up(t('night.ticketGot')) : upperData(n.venue_name ?? n.city_name)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
                {upcoming.length > 2 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                  {upcoming.slice(2).map((n) => (
                    <Pressable key={n.id} onPress={() => router.push(`/night/${n.slug}`)} style={({ pressed }) => [styles.poster, pressed && styles.pressed]} accessibilityRole="button">
                      <NightThumb night={n} />
                      <LinearGradient colors={[scrim(0.0), scrim(0.95)]} locations={[0.35, 1]} style={StyleSheet.absoluteFill} />
                      <Text style={styles.posterDate}>{up(at(n.starts_at))}</Text>
                      <View style={styles.posterText}>
                        <Text style={styles.posterTitle} numberOfLines={2}>{n.title.toLowerCase()}</Text>
                        <Text style={[styles.posterMono, ticketed.has(n.slug) && styles.posterRed]} numberOfLines={1}>
                          {ticketed.has(n.slug) ? up(t('night.ticketGot')) : upperData(n.venue_name ?? n.city_name)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
                ) : null}
                </>
              ) : (
                <Text style={[styles.prompt, styles.promptInk, styles.promptTight, styles.plain]}>{t('account.next.empty')}</Text>
              )}

                </>
              ) : (
                <>
              <View style={styles.underHead}>
                <Text style={styles.underTitle}>{up(t('account.next'))}</Text>
                {upcoming?.length && upcoming[0].starts_at ? <Text style={styles.underRed}>{up(tn('account.next.in', daysTo(upcoming[0].starts_at)))}</Text> : null}
              </View>
              {upcoming === null ? null : upcoming.length ? (
                <>
                {/* the next two, large, side by side (owner, 22.10.2026: more picture); the rest small */}
                <View style={styles.pair}>
                  {upcoming.slice(0, 2).map((n) => (
                    <Pressable key={n.id} onPress={() => router.push(`/night/${n.slug}`)} style={({ pressed }) => [styles.tile, { height: tileH }, pressed && styles.pressed]} accessibilityRole="button">
                      <NightThumb night={n} />
                      <Text style={styles.posterDate}>{up(at(n.starts_at))}</Text>
                      <View style={styles.tileText}>
                        <Text style={styles.tileTitle} numberOfLines={2}>{n.title.toLowerCase()}</Text>
                        <Text style={[styles.posterMono, ticketed.has(n.slug) && styles.posterRed]} numberOfLines={1}>
                          {ticketed.has(n.slug) ? up(t('night.ticketGot')) : upperData(n.venue_name ?? n.city_name)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
                {upcoming.length > 2 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                  {upcoming.slice(2).map((n) => (
                    <Pressable key={n.id} onPress={() => router.push(`/night/${n.slug}`)} style={({ pressed }) => [styles.poster, pressed && styles.pressed]} accessibilityRole="button">
                      <NightThumb night={n} />
                      <LinearGradient colors={[scrim(0.0), scrim(0.95)]} locations={[0.35, 1]} style={StyleSheet.absoluteFill} />
                      <Text style={styles.posterDate}>{up(at(n.starts_at))}</Text>
                      <View style={styles.posterText}>
                        <Text style={styles.posterTitle} numberOfLines={2}>{n.title.toLowerCase()}</Text>
                        <Text style={[styles.posterMono, ticketed.has(n.slug) && styles.posterRed]} numberOfLines={1}>
                          {ticketed.has(n.slug) ? up(t('night.ticketGot')) : upperData(n.venue_name ?? n.city_name)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
                ) : null}
                </>
              ) : (
                <Text style={[styles.prompt, styles.promptInk, styles.promptTight, styles.plain]}>{t('account.next.empty')}</Text>
              )}

              <View style={styles.underHead}>
                <Text style={styles.underTitle}>{up(t('account.sparks'))}</Text>
                {sparks?.length ? <Text style={styles.underGold}>{up(tn('account.sparks.open', sparks.length))}</Text> : null}
              </View>
              {sparks === null ? null : sparks.length ? (
                <>
                <View style={styles.pair}>
                  {sparks.slice(0, 2).map((sp) => (
                    <Pressable key={sp.id} onPress={() => router.push(`/spark/${sparkOf(sp.kind).kind}?invite=${sp.id}`)} style={({ pressed }) => [styles.tile, styles.tileGold, { height: tileH }, pressed && styles.pressed]} accessibilityRole="button">
                      <Image source={sparkOf(sp.kind).thumb} style={StyleSheet.absoluteFill} contentFit="cover" />
                      <Text style={[styles.posterDate, styles.posterGold]}>{up(at(sp.starts_at))}</Text>
                      <View style={styles.tileText}>
                        <Text style={styles.tileTitle} numberOfLines={2}>{sp.title.toLowerCase()}</Text>
                        <Text style={[styles.posterMono, styles.goldText]} numberOfLines={1}>{`${sp.going} ${t('spark.in.short')}${sp.place ? ` · ${upperData(sp.place)}` : ''}`}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
                {sparks.slice(2).map((sp, k) => {
                  const quiet = Math.max(0, sp.invited - sp.going - sp.not_going);
                  const total = Math.max(1, sp.invited);
                  return (
                    <Pressable key={sp.id} onPress={() => router.push(`/spark/${sparkOf(sp.kind).kind}?invite=${sp.id}`)} style={({ pressed }) => [styles.spark, pressed && styles.pressed]} accessibilityRole="button">
                      <Image source={sparkOf(sp.kind).thumb} style={styles.sparkPhoto} contentFit="cover" />
                      <View style={styles.sparkText}>
                        <Text style={styles.sparkTitle} numberOfLines={1}>{sp.title.toLowerCase()}</Text>
                        <Text style={styles.sparkMeta} numberOfLines={1}>{up(at(sp.starts_at))}{sp.place ? ` · ${upperData(sp.place)}` : ''}</Text>
                        <View style={styles.bar}>
                          <View style={[styles.barIn, { flex: sp.going / total }]} />
                          <View style={[styles.barOut, { flex: sp.not_going / total }]} />
                          <View style={{ flex: quiet / total }} />
                        </View>
                      </View>
                      <Text style={[styles.answers, k === 0 && styles.underGold]}>{`${sp.going} ${t('spark.in.short')}\n${sp.not_going} ${t('spark.out.short')}`}</Text>
                    </Pressable>
                  );
                })}
                </>
              ) : (
                <StartSpark height={tileH} />
              )}

                </>
              )}
            </View>
          ) : null}
        </View>

        {/* The collection starts halfway into the bottom of the first screen. Off for the mvp (content/flags.ts). */}
        {CARDS_ON ? (
        <>
        <View style={{ height: gap }} />
        <View onLayout={(e) => setHeadH(e.nativeEvent.layout.height)} style={[styles.row, styles.deckHead]}>
          <View style={styles.rowLeft}>
            <Text style={[styles.deckTitle, styles.onInk]}>{t('account.deck')}</Text>
            <View style={styles.dot} />
          </View>
          <Text style={[styles.small, styles.onInkSmall]} numberOfLines={1}>
            {up(real ? `${tn('account.nNights', collection.length)} · ${tn('account.nCities', cities)}` : (samples.length ? t('account.deck.sample') : t('account.deck.empty')))}
          </Text>
        </View>

        <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={[styles.deckScroll, { height: cardH }]} contentContainerStyle={styles.deck}>
          {collection.map((c, i) => (
            <Pressable
              key={`${c.t}-${i}`}
              onPress={() => {
                setOpen(i);
              }}
              style={({ pressed }) => [styles.card, i > 0 && { marginLeft: -Math.round(cardW * (1 - STEP)) }, pressed && styles.pressed]}
            >
              <AfterhoursCard data={c} index={i} width={cardW} />
            </Pressable>
          ))}
        </ScrollView>
        </>
        ) : null}

        <View style={[styles.rule, styles.onInkRule]} />
        <View style={[styles.row, styles.deckFoot]}>
          {CARDS_ON ? <Text style={[styles.small, styles.onInkSmall]}>{up(t('account.deck.hint'))}</Text> : <View />}
          {session ? (
            <Text style={[styles.small, styles.onInkSmall]}>{up(`${tn('account.nKept', profile?.kept_count ?? 0)} · ${tn('account.nFriends', profile?.friend_count ?? 0)}`)}</Text>
          ) : null}
        </View>
        {/* Edit profile under the collection (owner, 12.10.2026): the first screen is you and your cards. */}
        <Pressable
          onPress={() => router.push(signedIn ? '/profile' : '/signup')}
          style={({ pressed }) => [styles.button, styles.buttonInk, pressed && styles.pressed]}
        >
          <Text style={[styles.buttonText, styles.buttonInkText]}>{signedIn ? t('account.editProfile') : t('word.signup')}</Text>
        </Pressable>

        {/* Under the cards, on ink (design B in prototypes/account-paper.html, 12.10.2026; the
            paper went): coming up as a rail of posters with the date and the ticket, your
            sparks as gold-framed cards with the answers as a bar, your cities as chips. */}
        <View style={styles.under}>
          {!signedIn ? (
            <Pressable onPress={() => router.push('/signup')} style={({ pressed }) => pressed && styles.pressed}>
              <Text style={[styles.prompt, styles.promptInk]}>{t('account.more.guest')}</Text>
            </Pressable>
          ) : (
            <>
              {real || ALL_CITY_RECORDS ? (
                <>
                  <View style={styles.underHead}>
                    <Text style={styles.underTitle}>{up(t('account.cities'))}</Text>
                    <Text style={styles.underMute}>{cityRecords.length}</Text>
                  </View>
                  {/* a record for every city you have been to (owner, 22.10.2026), the nights counted under it; a tap shows it large */}
                  <FlatList
                    horizontal
                    data={cityRecords}
                    keyExtractor={([c]) => c}
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.records}
                    initialNumToRender={5}
                    maxToRenderPerBatch={5}
                    windowSize={3}
                    removeClippedSubviews
                    getItemLayout={(_, i) => ({ length: 96 + 14, offset: (96 + 14) * i, index: i })}
                    renderItem={({ item: [c, n] }) => (
                      <Pressable onPress={() => setRecordOpen([c, n])} style={({ pressed }) => [styles.record, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={c}>
                        <Image source={recordThumb(c)} style={styles.recordImage} contentFit="contain" />
                        <Text style={[styles.recordName, !n && styles.recordQuiet]} numberOfLines={1}>{c}</Text>
                        <Text style={styles.recordCount}>{n ? up(tn('account.nNights', n)) : ' '}</Text>
                      </Pressable>
                    )}
                  />
                </>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      {/* a record, large: the city's label as it is drawn */}
      <Modal visible={!!recordOpen} transparent animationType="fade" onRequestClose={() => setRecordOpen(null)}>
        <Scrim onPress={() => setRecordOpen(null)} />
        {recordOpen ? (
          <Pressable style={styles.recordBig} onPress={() => setRecordOpen(null)} accessibilityRole="button" accessibilityLabel={t('word.close')}>
            <Image source={recordFor(recordOpen[0]) ?? RECORD} style={{ width: width - brand.left * 2, height: width - brand.left * 2 }} contentFit="contain" />
            <Text style={styles.recordBigName}>{recordOpen[0]}</Text>
            <Text style={styles.recordBigCount}>{recordOpen[1] ? up(tn('account.nNights', recordOpen[1])) : up(t('account.cities.notYet'))}</Text>
          </Pressable>
        ) : null}
      </Modal>
      <PickerSheet
        open={sheet}
        title={t('account.photo')}
        options={[
          { id: 'change', label: t('account.photo.change') },
          { id: 'remove', label: t('account.photo.remove') },
        ]}
        selected={null}
        onSelect={picked}
        onClose={() => setSheet(false)}
        note={!session || isAnonymous ? t('account.photo.note.guest') : t('account.photo.note')}
      />

      {/* The card, enlarged. */}
      <Modal visible={open !== null} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        <Pressable style={styles.dim} onPress={() => setOpen(null)}>
          {open !== null && collection[open] && (
            <AfterhoursCard data={collection[open]} index={open} width={Math.min(width - 48, 360, Math.floor((height - 300) / 1.5))} />
          )}
          {/* Under the card: that night's room. Sample cards have none. */}
          {ROOMS_ON && open !== null && real && cards?.[open] ? (
            <Pressable
              onPress={() => {
                // Android: a page pushed while the modal closes ended up beneath it; close first, then navigate.
                const slug = cards[open].slug;
                setOpen(null);
                setTimeout(() => router.push(`/room/${slug}`), 260);
              }}
              hitSlop={12}
              style={({ pressed }) => [styles.roomLink, pressed && styles.pressed]}
            >
              <Text style={styles.roomLinkText}>afterhours</Text>
              <Text style={styles.roomLinkSub}>{up(cards[open].frozen ? t('account.roomFrozen') : t('account.roomOpen'))}</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
      <Tips page="account" tip={{ title: 'tips.account.1.t', body: 'tips.account.1.b', motion: 'tap' }} bottom={tabSpace + 12} />
    </View>
  );
}

// No sparks yet: one wide tile in the sparks' gold frame, a spark photo with the ink band,
// and a tap opens the flow on its spark panel (owner, 03.12.2026: the plain line looked bare).
const START_PHOTO = sparkOf('rooftop').photo; // the large one: the tile is full width
function StartSpark({ height }: { height: number }) {
  const { t, up } = useLang();
  return (
    <View style={styles.pair}>
      <Pressable
        onPress={() => router.navigate('/flow?panel=spark')}
        style={({ pressed }) => [styles.tile, styles.tileGold, { height: Math.round(height * 0.8) }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={t('account.sparks.start')}
        accessibilityHint={t('account.sparks.empty')}
      >
        <Image source={START_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" />
        <Text style={[styles.posterDate, styles.posterGold]}>{`+ ${up(t('account.sparks.new'))}`}</Text>
        <View style={styles.tileText}>
          <Text style={styles.tileTitle} numberOfLines={1}>{t('account.sparks.start')}</Text>
          <Text style={[styles.posterMono, styles.goldText]} numberOfLines={1}>{up(t('account.sparks.start.line'))}</Text>
        </View>
      </Pressable>
    </View>
  );
}

const GOLD = '#E8B04B'; // sparks (as on the map)

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  page: { flex: 1 },
  top: { paddingTop: brand.top + 48, paddingHorizontal: brand.left },
  firstUnder: { marginTop: 4 },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 60 },
  emptyTitle: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute, marginTop: 6 },
  emptyHint: { fontFamily: fonts.regular, fontSize: 13, color: colors.meta, textDecorationLine: 'underline' },
  title: { position: 'absolute', top: brand.top, left: brand.left, fontFamily: fonts.medium, fontSize: brand.smallSize, letterSpacing: -0.3, color: colors.paper },
  gear: { position: 'absolute', top: brand.top - 3, right: brand.left + 84 },
  panel: { position: 'absolute', top: brand.top - 3, right: brand.left + 128 },
  button: { alignSelf: 'stretch', marginTop: 20, height: 54, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.spot, borderRadius: radius.md },
  buttonText: { fontFamily: fonts.medium, fontSize: 17, letterSpacing: -0.3, color: colors.ink },
  buttonInk: { marginTop: 14, marginHorizontal: brand.left, height: 48, backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.paper },
  buttonInkText: { color: colors.paper, fontSize: 16 },
  deckHead: { paddingTop: 30 },
  deckFoot: { paddingBottom: 26 },
  onInk: { color: colors.paper },
  onInkSmall: { color: colors.mute },
  onInkRule: { borderTopColor: colors.ink3 },
  // The paper overlaps the poster with rounded top corners.
  under: { paddingHorizontal: brand.left, paddingTop: 10, paddingBottom: 18 },
  underHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 26, marginBottom: 10 },
  underTitle: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.4, color: colors.mute },
  underRed: { fontFamily: fonts.jet, fontSize: 9.5, letterSpacing: 1.2, color: colors.spotText },
  underGold: { fontFamily: fonts.jet, fontSize: 9.5, letterSpacing: 1.2, color: GOLD },
  underMute: { fontFamily: fonts.jet, fontSize: 9.5, letterSpacing: 1.2, color: colors.meta },
  promptTight: { marginTop: 0 },
  plain: { textDecorationLine: 'none' },
  linksRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: 12, columnGap: 12, marginTop: 22 },
  rail: { gap: 8, paddingRight: brand.left },
  pair: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  tile: { flex: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.ink3 },
  tileGold: { borderWidth: 1, borderColor: GOLD },
  // an ink band under the photo (words on a bright photo did not read, 22.10.2026)
  tileText: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 10, paddingTop: 9, paddingBottom: 10, backgroundColor: colors.poster },
  tileTitle: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 18, letterSpacing: -0.3, color: colors.onPhoto },
  posterGold: { color: GOLD },
  goldText: { color: GOLD },
  records: { gap: 14, paddingRight: brand.left },
  record: { width: 96, alignItems: 'center', gap: 4 },
  recordImage: { width: 96, height: 96 },
  recordName: { fontFamily: fonts.medium, fontSize: 12.5, letterSpacing: -0.2, color: colors.paper, marginTop: 4 },
  recordCount: { fontFamily: fonts.jet, fontSize: 8.5, letterSpacing: 1, color: colors.meta },
  recordQuiet: { color: colors.mute },
  recordBig: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 10 },
  recordBigName: { fontFamily: fonts.logo, fontSize: 30, letterSpacing: -0.6, color: colors.onPhoto, marginTop: 6 },
  recordBigCount: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.4, color: colors.onPhotoMute },
  poster: { width: 108, height: 140, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.ink3 },
  posterDate: { position: 'absolute', left: 7, top: 7, backgroundColor: colors.poster, color: colors.onPhoto, fontFamily: fonts.jet, fontSize: 8.5, letterSpacing: 1, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 5, overflow: 'hidden' },
  posterText: { position: 'absolute', left: 8, right: 8, bottom: 7 },
  posterTitle: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 14, letterSpacing: -0.2, color: colors.onPhoto, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  posterMono: { fontFamily: fonts.jet, fontSize: 8.5, letterSpacing: 1, color: colors.onPhoto, marginTop: 4, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  posterRed: { color: colors.onPhotoSpot },
  spark: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.ink3, borderRadius: radius.sm, padding: 9, marginTop: 6 },
  sparkFirst: { borderColor: GOLD, marginTop: 0 },
  sparkPhoto: { width: 36, height: 46, borderRadius: 5, backgroundColor: colors.ink3 },
  sparkText: { flex: 1, minWidth: 0 },
  sparkTitle: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -0.2, color: colors.paper },
  sparkMeta: { fontFamily: fonts.regular, fontSize: 11, color: colors.mute, marginTop: 2 },
  bar: { flexDirection: 'row', height: 5, borderRadius: 3, backgroundColor: colors.ink3, overflow: 'hidden', marginTop: 7 },
  barIn: { backgroundColor: GOLD },
  barOut: { backgroundColor: '#5a4a2a' },
  chipInk: { height: 30, paddingHorizontal: 11, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.ink3, justifyContent: 'center' },
  chipInkOn: { backgroundColor: colors.paper, borderColor: colors.paper },
  chipInkText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.paper },
  chipInkTextOn: { color: colors.ink },
  section: { marginTop: 22, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.rule, marginHorizontal: 0 },
  sectionFirst: { marginTop: 0, paddingTop: 0, borderTopWidth: 0 },
  sectionBody: { paddingHorizontal: brand.left, marginTop: 12, gap: 2 },
  runs: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.2, color: colors.spotText, marginTop: 14 },
  bio: { fontFamily: fonts.medium, fontSize: 19, lineHeight: 25, letterSpacing: -0.4, color: colors.paper, marginTop: 22 },
  about: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 23, color: colors.mute, marginTop: 8 },
  prompt: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.ink2, textDecorationLine: 'underline' },
  promptInk: { color: colors.mute, marginTop: 22 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.rule },
  lineMain: { flex: 1, gap: 3 },
  lineKey: { fontFamily: fonts.regular, fontSize: 14, color: colors.ink2 },
  lineTitle: { fontFamily: fonts.medium, fontSize: 16, letterSpacing: -0.3, color: colors.ink },
  lineValue: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.ink },
  answers: { fontFamily: fonts.jet, fontSize: 8.5, letterSpacing: 1, color: colors.meta, textAlign: 'right', lineHeight: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 32, paddingHorizontal: 13, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.rule, justifyContent: 'center' },
  chipText: { fontFamily: fonts.medium, fontSize: 13, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: brand.left },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  deckTitle: { fontFamily: fonts.medium, fontSize: 15, letterSpacing: -0.2, color: colors.ink },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.spot },
  small: { flexShrink: 1, fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.4, color: colors.ink2 },
  link: { fontFamily: fonts.regular, fontSize: 13, color: colors.ink, textDecorationLine: 'underline' },
  deckScroll: { flexGrow: 0, marginTop: 12 },
  deck: { paddingHorizontal: brand.left },
  card: {},
  rule: { borderTopWidth: 1, borderTopColor: colors.rule, marginHorizontal: brand.left, marginTop: 14, marginBottom: 12 },
  pressed: { opacity: 0.7 },
  dim: { flex: 1, backgroundColor: ground(0.92), alignItems: 'center', justifyContent: 'center', gap: 18 },
  roomLink: { alignItems: 'center', gap: 4, marginTop: 6, paddingHorizontal: 22, paddingVertical: 10, borderWidth: 1, borderColor: colors.spot, borderRadius: radius.md },
  roomLinkText: { fontFamily: fonts.logo, fontSize: 26, letterSpacing: -0.5, color: colors.spotText },
  roomLinkSub: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.4, color: colors.meta },
});

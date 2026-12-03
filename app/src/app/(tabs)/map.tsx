import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Tips from '@/components/Tips';
import { useTabReset } from '@/hooks/useTabReset';
import RangeSlider from '@/components/RangeSlider';
import { filterWhen, whenName, type When } from '@/data/when';
import { cityCentre } from '@/data/geo';
import { chooseCity, useHere } from '@/data/here';
import { useCities } from '@/data/cities';
import { useEventTypes } from '@/data/types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import Pill, { Chevron } from '@/components/Pill';
import PlacePicker from '@/components/PlacePicker';
import BigPicker from '@/components/BigPicker';
import WhenPicker from '@/components/WhenPicker';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router, useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import Animated, { Easing, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Image } from 'expo-image';
import MapWeb, { type PeoplePin, type Pin } from '@/components/MapWeb';
import NightThumb from '@/components/NightThumb';
import { peoplePlaces, type Places } from '@/data/peoplePlaces';
import { friendPhotos } from '@/data/photo';
import { friendsLive } from '@/data/checkin';
import { openPerson } from '@/components/People';
import SoundCorner from '@/components/SoundCorner';
import { useTabBarSpace } from '@/components/TabBar';
import { useAuth } from '@/auth/AuthContext';
import { fetchNear, type NearNight } from '@/data/near';
import { isNetworkError, useShelf } from '@/lib/offline';
import { friendsKept } from '@/data/friends';
import { sparksNear, type NearSpark } from '@/data/sparks';
import { sparkOf } from '@/content/sparks';
import { useLang } from '@/i18n';
import { colors, fonts, radius, ground, barStyle } from '@/theme/tokens';
import { brand } from '@/theme/layout';

// Without a location: the selected city's centre, else Munich.
const CENTRES: Record<string, [number, number]> = {
  munchen: [48.137, 11.575],
  istanbul: [41.03, 28.98],
  berlin: [52.52, 13.405],
  wien: [48.208, 16.373],
  koln: [50.937, 6.96],
  ankara: [39.93, 32.85],
};

const two = (n: number) => String(n).padStart(2, '0');
const kmText = (v: number) => (v < 10 ? v.toFixed(1) : String(Math.round(v)));
const distText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);


// Map: location permission, Leaflet in a WebView, red radius circle, nights as small squares
// (red when a friend kept it). Tapping a square hides the slider and slides a card up in 300 ms.
export default function MapScreen() {
  const { session } = useAuth();
  const { t, tn, tx, up } = useLang();
  const tabSpace = useTabBarSpace();
  const { width } = useWindowDimensions();
  const [me, setMe] = useState<[number, number] | null>(null);
  const [follow, setFollow] = useState<'me' | 'city'>('me');
  const [here, setHere] = useState<{ slug: string; name: string; centre: [number, number] } | null>(null);
  const [km, setKm] = useState(5); // drives the query and the circle; updated when the slider is released
  const [dragKm, setDragKm] = useState<number | null>(null); // large number shown while dragging
  const [when, setWhen] = useState<When | null>('week');
  const [rows, setRows] = useState<NearNight[]>([]);
  const freshNear = useShelf('near');
  const [missing, setMissing] = useState(false);
  // the last fetch failed for want of a network: say so instead of "0 nights" (D1)
  const [cutOff, setCutOff] = useState(false);
  const [picked, setPicked] = useState<NearNight | null>(null);
  // The opening pick (see armed below): its id while the user has not touched the card yet, so a
  // location fix that moves the circle can still move it to the new nearest night.
  const autoId = useRef<string | null>(null);
  const autoGone = useRef(false);
  // Every time the map tab opens, the nearest night opens as if its pin had been tapped (owner,
  // 03.12.2026: "haritaya basınca"). Armed on focus and only while focused: the tab is mounted
  // in the background at start, and a pick made there was wiped by the focus reset.
  const armed = useRef(false);
  const [focused, setFocused] = useState(false);
  // Sparks you can see (your own, and those of your waves): gold diamonds; picked like a night.
  const [sparks, setSparks] = useState<NearSpark[]>([]);
  const [pickedSpark, setPickedSpark] = useState<NearSpark | null>(null);
  const anyPicked = !!(picked || pickedSpark);
  const [sheet, setSheet] = useState<'city' | 'type' | 'when' | null>(null);
  const [type, setType] = useState<string | null>(null);
  const { cities } = useCities();
  const types = useEventTypes();
  const insets = useSafeAreaInsets();
  const [keptBy, setKeptBy] = useState<Map<string, string[]>>(new Map());
  // Tapping the tab again resets the view and re-fits the circle, even after manual panning.
  const [fresh, setFresh] = useState(0);
  const [recenter, setRecenter] = useState(0);
  // The friends view (owner, 28.10.2026): the button top right swaps the nights for your people,
  // the whole world in view; the same button swaps back. Under it: which wave to show.
  const [friendsView, setFriendsView] = useState(false);
  const [places, setPlaces] = useState<Places | null>(null);
  const [wave, setWave] = useState<0 | 1 | 2 | 3>(0);
  const [faces, setFaces] = useState<Map<string, string>>(new Map());
  const [outNow, setOutNow] = useState<Set<string>>(new Set());
  const [crowdNote, setCrowdNote] = useState<string | null>(null);
  useTabReset('map', () => {
    setPicked(null);
    setPickedSpark(null);
    setSheet(null);
    setType(null);
    setFollow('me');
    setWhen('week');
    setKm(5);
    setDragKm(null);
    setFresh((n) => n + 1);
  });

  const current = useHere();
  const stored = current.city ?? 'munchen';
  // With no city chosen yet only the slug is stored; the list knows its name ("münchen").
  const cityName = current.name ?? cities.find((c) => c.id === stored)?.name ?? here?.name ?? stored;
  const fallbackCentre = CENTRES[stored] ?? CENTRES.munchen;
  const atCity = follow === 'city' || !me;
  const centre = !atCity && me ? me : (here?.centre ?? fallbackCentre);

  // Every time the map opens (from another tab too), it centres on you: the last known
  // position at once, then a fresh fix when it comes. No permission or no fix: the map
  // stays on the city and "near me" is not offered.
  const locate = useCallback(() => {
    let cancelled = false;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (cancelled || status !== 'granted') return;
      const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }).catch(() => null);
      if (cancelled) return;
      if (last) setMe([last.coords.latitude, last.coords.longitude]);
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (cancelled) return;
        setMe([pos.coords.latitude, pos.coords.longitude]);
      } catch {
        /* no fix */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  useFocusEffect(
    useCallback(() => {
      setFollow('me');
      setPicked(null);
      setPickedSpark(null);
      setRecenter((n) => n + 1);
      armed.current = true;
      autoId.current = null;
      autoGone.current = false;
      setFocused(true);
      const stop = locate();
      return () => {
        setFocused(false);
        stop();
      };
    }, [locate]),
  );

  // data/here.ts picks the city for every tab; only the centre is computed here.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const centre = (await cityCentre(stored).catch(() => null)) ?? CENTRES[stored] ?? CENTRES.munchen;
      if (!cancelled) setHere({ slug: stored, name: current.name ?? stored, centre });
    })();
    return () => {
      cancelled = true;
    };
  }, [stored, current.name]);

  // Nights friends kept: red squares, names on the card.
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    friendsKept(200)
      .then((fk) => {
        if (cancelled) return;
        const m = new Map<string, string[]>();
        fk.forEach((k) => {
          const names = m.get(k.id) ?? [];
          const n = k.friend.toLowerCase();
          if (!names.includes(n)) names.push(n);
          m.set(k.id, names);
        });
        setKeptBy(m);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session]);

  const [lat, lng] = centre;
  const shown = useMemo(
    () => (filterWhen(rows, when) as NearNight[]).filter((n) => !type || n.type_slug === type).sort((a, b) => a.distance_km - b.distance_km),
    [rows, when, type],
  );
  // nights per type around here, for the type picker
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (filterWhen(rows, when) as NearNight[]).forEach((n) => (c[n.type_slug] = (c[n.type_slug] ?? 0) + 1));
    return c;
  }, [rows, when]);
  const withFriends = shown.filter((n) => keptBy.has(n.id)).length;
  const pins = useMemo<Pin[]>(
    () => [
      ...shown.map((n) => ({ id: n.id, lat: n.lat, lng: n.lng, friends: keptBy.has(n.id) })),
      ...sparks.map((sp) => ({ id: sp.id, lat: sp.lat, lng: sp.lng, friends: false, spark: true })),
    ],
    [shown, keptBy, sparks],
  );
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    sparksNear(lat, lng, km).then((list) => {
      if (cancelled) return;
      setSparks(list);
      setPickedSpark((p) => (p ? (list.find((x) => x.id === p.id) ?? null) : null));
    });
    return () => {
      cancelled = true;
    };
  }, [lat, lng, km, session]);
  useEffect(() => {
    let cancelled = false;
    fetchNear(lat, lng, km, 200)
      .then((r) => ({ ...r, cut: false }), (e) => ({ rows: [] as NearNight[], missing: false, cut: isNetworkError(e) }))
      .then((r) => {
        if (cancelled) return;
        setCutOff(r.cut);
        setRows(r.rows);
        setMissing(r.missing);
        // the opening pick fell out of the new list (the location fix moved the circle): pick again
        if (autoId.current && !r.rows.some((x) => x.id === autoId.current)) autoGone.current = true;
        setPicked((p) => (p && r.rows.some((x) => x.id === p.id) ? p : null));
      });
    return () => {
      cancelled = true;
    };
  }, [lat, lng, km, freshNear]);

  // Opening pick: the nearest night in view (the list is sorted by distance from the circle's
  // centre: you, or the city without a location) opens as if its pin were tapped; the pin
  // lights up and the map pans to it the same way. Waits a moment so the circle's fit animation
  // ends before the pan. Not in the friends view; nothing to pick: stays as it was.
  useEffect(() => {
    if (!focused || friendsView) return;
    if (autoId.current) {
      const stillAuto = picked ? picked.id === autoId.current : !pickedSpark && autoGone.current;
      if (!stillAuto) {
        // the user tapped another pin, swiped, closed the card or changed a filter: theirs now
        autoId.current = null;
        autoGone.current = false;
        return;
      }
    } else if (!armed.current) return;
    else if (picked || pickedSpark) {
      // the user opened something before the opening pick came: leave it
      armed.current = false;
      return;
    }
    const nearest = shown[0];
    if (!nearest || nearest.id === picked?.id) return;
    const timer = setTimeout(() => {
      armed.current = false;
      autoId.current = nearest.id;
      autoGone.current = false;
      setPickedSpark(null);
      setPicked(nearest);
    }, 450);
    return () => clearTimeout(timer);
  }, [shown, picked, pickedSpark, friendsView, focused]);

  // On tap: slider fades, card slides in (300 ms, ease-out); reversed on close.
  const open = useSharedValue(0);
  useEffect(() => {
    open.set(withTiming(anyPicked ? 1 : 0, { duration: 300, easing: Easing.out(Easing.cubic) }));
  }, [anyPicked, open]);
  const restStyle = useAnimatedStyle(() => ({ opacity: 1 - open.value }));
  const cardStyle = useAnimatedStyle(() => ({ opacity: open.value, transform: [{ translateY: (1 - open.value) * 40 }] }));

  // The card walks the map (11.10.2026): a swipe left takes the next night, right the one
  // before, in the order of the pins (nearest first); the map pans to the pin when it is
  // under the card or off the screen. Here a swipe is not keep / let go, as on the flow:
  // the card has its own GO strip and the night's page for that.
  const dx = useSharedValue(0);
  const walk = (dir: 1 | -1) => {
    setPicked((p) => {
      if (!p || shown.length < 2) return p;
      const i = shown.findIndex((n) => n.id === p.id);
      return shown[(i + dir + shown.length) % shown.length] ?? p;
    });
  };
  const STEP = 56;
  const walkPan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-16, 16])
    .onUpdate((e) => {
      dx.set(e.translationX);
    })
    .onEnd((e) => {
      const far = Math.abs(e.translationX) > STEP || Math.abs(e.velocityX) > 700;
      if (far && shown.length > 1) {
        const dir: 1 | -1 = e.translationX < 0 ? 1 : -1;
        // out the way it went, then in from the other side with the next night
        dx.set(withTiming(-dir * width * 0.6, { duration: 140 }, () => {
          runOnJS(walk)(dir);
          dx.set(dir * width * 0.4);
          dx.set(withSpring(0, { damping: 18, stiffness: 180 }));
        }));
      } else {
        dx.set(withSpring(0, { damping: 18, stiffness: 180 }));
      }
    });
  const walkStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dx.value }],
    opacity: interpolate(Math.abs(dx.value), [0, width * 0.6], [1, 0.2]),
  }));

  const whenLabel = when ? whenName(when, tx) : t('when.any');
  const typeLabel = type ? tx('type.' + type, types.find((ty) => ty.id === type)?.label ?? type) : t('type.all');
  const bigKm = dragKm ?? km;
  const pickedFriends = picked ? (keptBy.get(picked.id) ?? []) : [];
  const time = (iso: string | null) => {
    if (!iso) return t('deck.tba');
    const d = new Date(iso);
    return isNaN(d.getTime()) ? t('deck.tba') : `${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  // on foot at 5 km/h, at least a minute
  // distance and walk only from you: measured from the city centre they would say "0 m" (03.12.2026)
  const walkText = (km: number) => t('map.walk', { n: Math.max(1, Math.round((km / 5) * 60)) });

  const toggleFriends = () => {
    const on = !friendsView;
    setFriendsView(on);
    setCrowdNote(null);
    setPicked(null);
    setPickedSpark(null);
    if (on && session) {
      peoplePlaces().then(setPlaces, () => setPlaces({ friends: [], crowd: [] }));
      friendPhotos().then(setFaces, () => {});
      friendsLive().then((l) => setOutNow(new Set(l.map((x) => x.friend_id))), () => {});
    }
  };
  const peoplePins = useMemo<PeoplePin[]>(() => {
    if (!places) return [];
    const out: PeoplePin[] = [];
    // everyone in one city stands in a small grid around its middle: friends first, then the
    // waves, four to a row, the same room for each (owner, 28.10.2026: one standard)
    const perCity = new Map<string, Omit<PeoplePin, 'dx' | 'dy'>[]>();
    const put = (city: string, p: Omit<PeoplePin, 'dx' | 'dy'>) => perCity.set(city, [...(perCity.get(city) ?? []), p]);
    if (wave === 0 || wave === 1) for (const f of places.friends) put(f.city, { id: `f:${f.h ?? f.id}`, w: 1, lat: f.lat, lng: f.lng, label: (f.n ?? f.h ?? '').toLowerCase(), photo: faces.get(f.id), live: outNow.has(f.id) });
    for (const c of places.crowd) if (wave === 0 || wave === c.w) put(c.city, { id: `c:${c.w}:${c.city}`, w: c.w, lat: c.lat, lng: c.lng, label: t(c.w === 2 ? 'fmap.w2' : 'fmap.w3'), n: c.n });
    for (const list of perCity.values()) {
      const cols = Math.min(4, list.length), rows = Math.ceil(list.length / cols);
      list.forEach((p, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        out.push({ ...p, dx: (col - (cols - 1) / 2) * 62, dy: (row - (rows - 1) / 2) * 62 });
      });
    }
    return out;
  }, [places, wave, faces, outNow, t]);
  const onPerson = (id: string) => {
    if (id.startsWith('f:')) return openPerson(id.slice(2));
    const [, w, city] = id.split(':');
    const c = places?.crowd.find((x) => String(x.w) === w && x.city === city);
    if (c) setCrowdNote(tn(c.w === 2 ? 'fmap.inW2' : 'fmap.inW3', c.n, { city: c.name.toLowerCase() }));
  };

  return (
    <View style={styles.root}>
      <StatusBar style={barStyle} />
      <MapWeb
        key={fresh}
        recenter={recenter}
        lat={lat}
        lng={lng}
        km={km}
        liveKm={dragKm ?? undefined}
        me={me}
        pins={pins}
        picked={picked?.id ?? pickedSpark?.id ?? null}
        onPick={(id) => {
          setPicked(id ? (rows.find((r) => r.id === id) ?? null) : null);
          setPickedSpark(id ? (sparks.find((sp) => sp.id === id) ?? null) : null);
        }}
        pad={{ top: brand.top + 90, bottom: tabSpace + 150 }}
        people={peoplePins}
        peopleOn={friendsView}
        onPerson={onPerson}
      />

      {/* As in the flow: where, big; what · when · near me as pills under it. */}
      <View style={[styles.head, { top: Math.max(brand.top, insets.top + 24) - 8 }]} pointerEvents="box-none">
        <Pressable onPress={() => setSheet('city')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('filter.where')} style={({ pressed }) => [styles.city, pressed && { opacity: 0.6 }]}>
          <Svg width={14} height={18} viewBox="0 0 14 18">
            <Path d="M7 17s6-5.6 6-10A6 6 0 0 0 1 7c0 4.4 6 10 6 10Z" fill={colors.spot} />
            <Circle cx={7} cy={7} r={2.2} fill={colors.ink} />
          </Svg>
          <Text style={styles.cityText} numberOfLines={1}>{atCity ? cityName : t('map.nearMe')}</Text>
          <Chevron color={colors.paper} />
        </Pressable>
        <View style={styles.pills}>
          {/* the nights' filters; in the friends view only the switch back */}
          {!friendsView ? (
            <>
              <Pill label={typeLabel} active={!!type} onPress={() => setSheet('type')} a11y={t('filter.what')} />
              <Pill label={whenLabel} active={!!when} onPress={() => setSheet('when')} a11y={t('filter.when')} />
              {me ? <Pill label={t('map.nearMe')} active={!atCity} chevron={false} onPress={() => { setFollow(atCity ? 'me' : 'city'); setPicked(null); setPickedSpark(null); }} a11y={t('map.nearMe')} /> : null}
            </>
          ) : null}
          {session ? (
            <Pressable onPress={toggleFriends} hitSlop={8} accessibilityRole="switch" accessibilityState={{ checked: friendsView }} style={({ pressed }) => [styles.fview, friendsView && styles.fviewOn, pressed && { opacity: 0.7 }]}>
              <View style={[styles.fviewDot, friendsView && styles.fviewDotOn]} />
              <Text style={[styles.fviewText, friendsView && styles.fviewTextOn]}>{t('fmap.toggle')}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <SoundCorner />

      {friendsView ? (
        <View style={[styles.fcard, { bottom: tabSpace + 8 }]}>
          <View style={styles.fchips}>
            {([0, 1, 2, 3] as const).map((w) => (
              <Pressable key={w} onPress={() => { setWave(w); setCrowdNote(null); }} style={[styles.fchip, wave === w && styles.fchipOn]} accessibilityRole="tab" accessibilityState={{ selected: wave === w }}>
                <Text style={[styles.fchipText, wave === w && styles.fchipTextOn]} numberOfLines={1}>
                  {t(w === 0 ? 'fmap.all' : w === 1 ? 'fmap.friends' : w === 2 ? 'fmap.w2' : 'fmap.w3')}
                  <Text style={styles.fchipCount}> {!places ? '·' : w === 0 ? places.friends.length + places.crowd.reduce((a, c) => a + c.n, 0) : w === 1 ? places.friends.length : places.crowd.filter((c) => c.w === w).reduce((a, c) => a + c.n, 0)}</Text>
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.fnote} numberOfLines={2}>
            {crowdNote ?? (!places ? up(t('person.loading')) : !places.friends.length && !places.crowd.length ? t('fmap.none') : t('fmap.hint'))}
          </Text>
        </View>
      ) : null}

      {/* Idle: large radius, counts, red slider. */}
      {!friendsView ? (
      <Animated.View style={[styles.rest, { bottom: tabSpace + 8 }, restStyle]} pointerEvents={anyPicked ? 'none' : 'auto'}>
        <View style={styles.restRow}>
          <Text style={styles.big}>
            {bigKm < 1 ? Math.round(bigKm * 1000) : kmText(bigKm)}
            <Text style={styles.bigUnit}>{bigKm < 1 ? 'm' : 'km'}</Text>
          </Text>
          <View style={styles.counts}>
            <Text style={styles.jetMeta}>{up(cutOff ? t('map.offline') : missing ? t('map.notLive') : tn('map.nights', shown.length))}</Text>
            {!cutOff && !missing && shown.length === 0 && sparks.length === 0 ? <Text style={styles.jetMeta}>{up(t('map.none'))}</Text> : null}
            {withFriends > 0 ? <Text style={styles.jetRed}>{up(t('map.withFriends', { n: withFriends }))}</Text> : null}
            {sparks.length > 0 ? <Text style={styles.jetGold}>{up(tn('map.sparks', sparks.length))}</Text> : null}
          </View>
        </View>
        <RangeSlider
          min={0.5}
          max={30}
          value={km}
          width={width - brand.left * 2}
          showLabel={false}
          accent={colors.spot}
          format={(v) => kmText(v)}
          onChange={(v) => setDragKm(v)}
          onEnd={(v) => {
            setDragKm(null);
            setKm(Math.round(v * 10) / 10);
          }}
        />
      </Animated.View>
      ) : null}

      {/* Selected night: a calm card (owner, 03.12.2026) — photo left, the name on top, the
          details in plain words under it, close and go on the right. A swipe still walks to
          the next / previous pin; the "1 of 6" counter is gone from sight. */}
      {picked ? (
        <GestureDetector gesture={walkPan}>
        <Animated.View style={[styles.caption, { bottom: tabSpace + 8 }, cardStyle, walkStyle]}>
          <View style={styles.capPhoto}>
            <NightThumb night={picked} />
          </View>
          <View style={styles.capText}>
            <Text style={styles.capName} numberOfLines={2}>{picked.title.toLowerCase()}</Text>
            <Text style={styles.capLine} numberOfLines={1}>
              {[picked.venue_name?.toLowerCase(), (tx('type.' + picked.type_slug, '') || picked.type_name || '').toLowerCase()].filter(Boolean).join(' · ')}
            </Text>
            <Text style={styles.capLine} numberOfLines={1}>
              <Text style={styles.capStrong}>{time(picked.starts_at)}</Text>
              {atCity ? '' : ` · ${distText(picked.distance_km)} · ${walkText(picked.distance_km)}`}
            </Text>
            {pickedFriends.length ? (
              <Text style={[styles.capNote, { color: colors.spotText }]} numberOfLines={1}>
                {tn('map.keptBy', pickedFriends.length, { names: pickedFriends.join(', ').toLowerCase() })}
              </Text>
            ) : null}
          </View>
          <View style={styles.capSide}>
            <Pressable onPress={() => setPicked(null)} hitSlop={12} accessibilityRole="button">
              <Text style={styles.capClose}>{t('word.close')}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.capGo, pressed && { opacity: 0.75 }]}
              onPress={() => router.push(`/night/${picked.slug}`)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t('map.goLabel')}
            >
              <Text style={styles.capGoText}>{t('map.go')} →</Text>
            </Pressable>
          </View>
        </Animated.View>
        </GestureDetector>
      ) : null}

      {/* Selected spark: the same card, gold where a night is red. */}
      {pickedSpark ? (
        <Animated.View style={[styles.caption, { bottom: tabSpace + 8 }, cardStyle]}>
          <View style={[styles.capPhoto, styles.capPhotoGold]}>
            <Image source={sparkOf(pickedSpark.kind).thumb} style={StyleSheet.absoluteFill} contentFit="cover" />
          </View>
          <View style={styles.capText}>
            <Text style={[styles.capName, styles.capGold]} numberOfLines={2}>{pickedSpark.title.toLowerCase()}</Text>
            <Text style={styles.capLine} numberOfLines={1}>
              {[t(sparkOf(pickedSpark.kind).label), pickedSpark.place?.toLowerCase()].filter(Boolean).join(' · ')}
            </Text>
            <Text style={styles.capLine} numberOfLines={1}>
              <Text style={styles.capStrong}>{time(pickedSpark.starts_at)}</Text>
              {atCity ? '' : ` · ${distText(pickedSpark.distance_km)} · ${walkText(pickedSpark.distance_km)}`}
            </Text>
            <Text style={[styles.capNote, styles.capGold]} numberOfLines={1}>
              {pickedSpark.mine ? t('map.yourSpark') : t('spark.hosting', { name: (pickedSpark.host_name ?? pickedSpark.host_handle ?? '').toLowerCase() })}
              {' · '}
              {pickedSpark.my_answer === 'in' || pickedSpark.my_answer === 'out'
                ? t(pickedSpark.my_answer === 'in' ? 'spark.answered.in' : 'spark.answered.out').replace(/\.$/, '')
                : t('spark.going', { n: pickedSpark.going })}
            </Text>
          </View>
          <View style={styles.capSide}>
            <Pressable onPress={() => setPickedSpark(null)} hitSlop={12} accessibilityRole="button">
              <Text style={styles.capClose}>{t('word.close')}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.capGo, styles.capGoGold, pressed && { opacity: 0.75 }]}
              onPress={() => router.push(`/spark/${pickedSpark.kind}?invite=${pickedSpark.id}`)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t('map.goLabel')}
            >
              <Text style={[styles.capGoText, styles.capGoTextGold]}>{t('map.go')} →</Text>
            </Pressable>
          </View>
        </Animated.View>
      ) : null}

      <PlacePicker
        open={sheet === 'city'}
        cities={cities}
        selected={current.city}
        onSelect={(id) => {
          chooseCity(id, id ? (cities.find((c) => c.id === id)?.name ?? id) : null);
          setFollow('city');
          setPicked(null);
          setPickedSpark(null);
        }}
        onClose={() => setSheet(null)}
      />
      <BigPicker
        open={sheet === 'type'}
        title={t('filter.what')}
        options={[
          { id: '*', label: t('type.all'), count: Object.values(counts).reduce((a, n) => a + n, 0) },
          ...types.map((ty) => ({ id: ty.id, label: tx('type.' + ty.id, ty.label), count: counts[ty.id] ?? 0 })),
        ]}
        selected={type ?? '*'}
        onSelect={(id) => {
          setType(id === '*' ? null : id);
          setPicked(null);
        }}
        onClose={() => setSheet(null)}
      />
      <WhenPicker
        open={sheet === 'when'}
        rows={rows}
        selected={when}
        onSelect={(v) => {
          setWhen(v);
          setPicked(null);
        }}
        onClose={() => setSheet(null)}
      />
      <Tips page="map" tip={{ title: 'tips.map.1.t', body: 'tips.map.1.b', motion: 'pins' }} bottom={tabSpace + 12} />
    </View>
  );
}

const GOLD = '#E8B04B'; // sparks on the map (the same gold as their diamonds)

const styles = StyleSheet.create({
  fview: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.card, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, elevation: 3 },
  fviewOn: { backgroundColor: colors.spot },
  fviewDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.mute },
  fviewDotOn: { backgroundColor: colors.onSpot },
  fviewText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.paper },
  fviewTextOn: { color: colors.onSpot },
  fcard: { position: 'absolute', left: brand.left, right: brand.left, backgroundColor: colors.card, borderRadius: 22, padding: 12, gap: 10, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, elevation: 4 },
  fchips: { flexDirection: 'row', gap: 6 },
  fchip: { flex: 1, alignItems: 'center', borderRadius: radius.pill, paddingVertical: 8, backgroundColor: colors.ink3 },
  fchipOn: { backgroundColor: colors.paper },
  fchipText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.mute },
  fchipTextOn: { color: colors.ink },
  fchipCount: { fontFamily: fonts.jet, fontSize: 10 },
  fnote: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17, color: colors.mute, textAlign: 'center', paddingHorizontal: 6 },
  root: { flex: 1, backgroundColor: colors.ink },
  head: { position: 'absolute', left: brand.left, right: brand.left, zIndex: 1 },
  city: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: '72%' },
  cityText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 26, lineHeight: 30, letterSpacing: -0.8, color: colors.paper, textShadowColor: ground(0.6), textShadowRadius: 8 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 },
  title: { position: 'absolute', top: brand.top - 8, left: brand.left, fontFamily: fonts.semibold, fontSize: 30, lineHeight: 32, letterSpacing: -0.9, color: colors.paper },
  subRow: { position: 'absolute', top: brand.top + 32, left: brand.left, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: colors.paper },
  rest: { position: 'absolute', left: brand.left, right: brand.left },
  restRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 2 },
  big: { fontFamily: fonts.logo, fontSize: 64, lineHeight: 60, letterSpacing: -1.5, color: colors.paper },
  bigUnit: { fontSize: 28, letterSpacing: -0.5 },
  counts: { alignItems: 'flex-end', gap: 4, paddingBottom: 6 },
  jetMeta: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.2, color: colors.meta },
  jetGold: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.2, color: GOLD },
  jetRed: { fontFamily: fonts.jet, fontSize: 10, letterSpacing: 1.2, color: colors.spotText },
  // the picked night / spark card (03.12.2026): photo · words · close over go
  caption: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'stretch', gap: 12, padding: 12, backgroundColor: colors.card, borderRadius: radius.lg, shadowColor: '#000', shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  capPhoto: { width: 68, height: 68, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.sleeve, alignSelf: 'center' },
  capPhotoGold: { borderWidth: 1.5, borderColor: GOLD },
  capText: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 3 },
  capName: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 20, letterSpacing: -0.3, color: colors.paper, marginBottom: 1 },
  capGold: { color: GOLD },
  capLine: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: colors.mute },
  capStrong: { fontFamily: fonts.medium, color: colors.paper },
  capNote: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 16, marginTop: 1 },
  capSide: { alignItems: 'flex-end', justifyContent: 'space-between', paddingVertical: 2 },
  capClose: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  capGo: { flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.spot },
  capGoGold: { backgroundColor: GOLD },
  capGoText: { fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -0.1, color: colors.onSpot },
  capGoTextGold: { color: colors.poster },
});

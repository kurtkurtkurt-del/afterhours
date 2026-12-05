import { SITE } from '@/data/deck';
import { serverText } from '@/lib/serverText';
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Logo from '@/components/Logo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Storage from 'expo-sqlite/kv-store';
import BackButton, { EdgeBack } from '@/components/BackButton';
import PhotoBox from '@/components/PhotoBox';
import PickerSheet from '@/components/PickerSheet';
import PullDownScroll from '@/components/PullDownScroll';
import SoundCorner from '@/components/SoundCorner';
import { Mark, Panel, Row, Section, Switch, Value } from '@/components/Row';
import { setTapOn, tapSupported, useTapOn } from '@/lib/tap';
import { useAuth } from '@/auth/AuthContext';
import { useAmbient } from '@/audio/AmbientContext';
import { forgetPhoto, removePhoto, usePhoto } from '@/data/photo';
import { useProfile } from '@/data/profile';
import { myBlocks, unblockUser, type Blocked } from '@/data/friends';
import DoorCode from '@/components/DoorCode';
import { resetTips } from '@/components/Tips';
import { changeEmail, changePassword, deleteEverything, hasPassword, reauth, signedInRecently } from '@/data/safety';
import { signInAgain } from '@/auth/reauth';
import { exportToFile } from '@/data/settings';
import { DJS_ON, FILM_ON, GROUPS_ON, POSTS_ON, TAP_ON, TIPS_ON, WAVES_ON } from '@/content/flags';
import CodeSheet from '@/components/CodeSheet';
import { useFeedback } from '@/components/FeedbackSheet';
import { blockedName } from '@/lib/safetyRules';
import { ACCOUNT_TYPES, fetchSettings, saveSettings, setAccountType, type AccountType, type Settings } from '@/data/settings';
import { isStaff, refreshRole, useRole } from '@/data/staff';
import { pushStatus, registerPush, type PushStatus } from '@/lib/push';
import { useRefreshOnFocus } from '@/hooks/useRefresh';
import { genres, type Genre } from '@/content/music';
import { langNames, langs, upperData, useLang, type Lang } from '@/i18n';
import { ACCENTS, colors, fonts, radius, type AccentId, barStyle } from '@/theme/tokens';
import { chooseAccent, currentAccent } from '@/data/accent';
import { chooseTheme, currentTheme } from '@/data/theme';
import { brand } from '@/theme/layout';

// Settings home: the profile card (photo, name, "edit"), then one row per group —
// app, privacy, notifications, account, about — each opening its own page
// (settings?section=…), so every setting is one or two taps away.
// Form fields live on /profile, not here. Every page closes by pulling down.
// › opens inside the app, ↗ leaves it.
// Notification switches in three groups (26_push.sql).
const NOTIFY = [
  {
    title: 'notify.friends',
    rows: [
      { key: 'notify_requests', label: 'notify.requests', hint: 'notify.requests.hint' },
      { key: 'notify_accepts', label: 'notify.accepts', hint: 'notify.accepts.hint' },
      { key: 'notify_matches', label: 'notify.matches', hint: 'notify.matches.hint' },
      { key: 'notify_live', label: 'notify.live', hint: 'notify.live.hint' },
    ],
  },
  {
    title: 'notify.nights.title',
    rows: [
      { key: 'notify_nights', label: 'notify.nights', hint: 'notify.nights.hint' },
      { key: 'notify_rooms', label: 'notify.rooms', hint: 'notify.rooms.hint' },
      { key: 'notify_replies', label: 'notify.replies', hint: 'notify.replies.hint' },
    ],
  },
  {
    title: 'notify.discovery',
    rows: [
      { key: 'notify_digest', label: 'notify.digest', hint: 'notify.digest.hint' },
      { key: 'notify_djs', label: 'notify.djs', hint: 'notify.djs.hint' },
      ...(WAVES_ON ? [{ key: 'notify_waves', label: 'notify.waves', hint: 'notify.waves.hint' } as const] : []),
      { key: 'notify_sparks', label: 'notify.sparks', hint: 'notify.sparks.hint' },
    ],
  },
  {
    // 48_group_push.sql
    title: 'notify.together',
    rows: [
      ...(GROUPS_ON ? [{ key: 'notify_groups', label: 'notify.groups', hint: 'notify.groups.hint' } as const] : []),
      ...(POSTS_ON ? [{ key: 'notify_posts', label: 'notify.posts', hint: 'notify.posts.hint' } as const] : []),
      { key: 'notify_dms', label: 'notify.dms', hint: 'notify.dms.hint' },
    ],
  },
] as const;

type SectionId = 'app' | 'privacy' | 'notify' | 'account' | 'about';
const TITLES = { home: 'settings.title', app: 'settings.app', privacy: 'settings.privacy', notify: 'notify.title', account: 'settings.account', about: 'settings.about' } as const;
const openSection = (section: SectionId) => router.push({ pathname: '/settings', params: { section } });

export default function SettingsScreen() {
  const { section } = useLocalSearchParams<{ section?: SectionId }>();
  const { session, signOut, isAnonymous } = useAuth();
  const tick = useRefreshOnFocus('settings');
  // Refresh the card after returning from the profile page.
  const profile = useProfile(tick);
  const tapOn = useTapOn();
  const ambient = useAmbient();
  const insets = useSafeAreaInsets();
  const { photo, broken } = usePhoto();
  const { t, tx, up, lang, setLang } = useLang();
  // "send us a note": a sheet in the app (J-010), no longer the site's page
  const feedback = useFeedback('settings');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sheet, setSheet] = useState<'sound' | 'locale' | 'kept' | 'type' | 'accent' | 'theme' | null>(null);
  // Changing the sign-in (53): the field being asked for, and what came back.
  // current: the old password before a new one; verify: the password before deleting (F19).
  const [ask, setAsk] = useState<'email' | 'password' | 'current' | 'verify' | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const submitAsk = (value: string) => {
    const kind = ask;
    setAskError(null);
    if (kind === 'current') {
      reauth(value).then(() => setAsk('password'), (e) => setAskError(serverText(e)));
      return;
    }
    if (kind === 'verify') {
      reauth(value).then(() => { setAsk(null); confirmDelete(); }, (e) => setAskError(serverText(e)));
      return;
    }
    (kind === 'email' ? changeEmail(value) : changePassword(value)).then(
      () => {
        setAsk(null);
        Alert.alert(t(kind === 'email' ? 'settings.email.sent' : 'settings.password.done'));
      },
      (e) => setAskError(serverText(e)),
    );
  };
  // admin and community manager are given (42_staff.sql); the code only switches user ↔ dj.
  const accountType = useRole();
  const given = isStaff(accountType);
  // The type picked in the list, waiting for its code.
  const [wanted, setWanted] = useState<AccountType | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);

  const uid = session?.user.id;
  useEffect(() => {
    if (!uid) return;
    let live = true;
    fetchSettings(uid).then((s) => live && s && setSettings(s));
    return () => {
      live = false;
    };
  }, [uid]);

  // The people you blocked (50_blocks.sql), read when the privacy page opens.
  const [blocked, setBlocked] = useState<Blocked[] | null>(null);
  useEffect(() => {
    if (!uid || section !== 'privacy') return;
    let live = true;
    myBlocks().then((rows) => live && setBlocked(rows), () => live && setBlocked([]));
    return () => {
      live = false;
    };
  }, [uid, section, tick]);
  const confirmUnblock = (b: Blocked) => {
    // a row with no name asks about "this member" (R4-12), not "a member you blocked unblock?"
    const name = blockedName(b);
    Alert.alert(name ? t('block.undo.title', { name }) : t('block.undo.title.someone'), t('block.undo.body'), [
      { text: t('block.keep'), style: 'cancel' },
      {
        text: t('block.undo'),
        onPress: () =>
          unblockUser(b.id)
            .then(() => setBlocked((cur) => (cur ?? []).filter((x) => x.id !== b.id)))
            .catch((e) => Alert.alert(t('block.failed'), serverText(e))),
      },
    ]);
  };

  // Whether this phone may show notifications; re-read when returning from the system settings.
  const [push, setPush] = useState<PushStatus>('undetermined');
  useEffect(() => {
    pushStatus().then(setPush, () => setPush('unsupported'));
  }, [tick]);
  const allowPush = () => {
    if (push === 'denied') return Linking.openSettings();
    registerPush(true).then(setPush, () => {});
  };

  const patch = (p: Partial<Settings>) => {
    if (!uid || !settings) return;
    setSettings((cur) => (cur ? { ...cur, ...p } : cur));
    // On failure, restore the server value; two quick taps must not race.
    saveSettings(uid, p).catch(() => fetchSettings(uid).then((s) => s && setSettings(s)));
  };

  const typeName = (id: AccountType | null) => ACCOUNT_TYPES.find((a) => a.id === id)?.label ?? '…';
  const submitCode = (code: string) => {
    if (!wanted) return;
    setAccountType(wanted, code)
      .then((r) => {
        if (r !== 'ok') return setCodeError(t(r === 'locked' ? 'settings.type.locked' : 'settings.type.wrong'));
        refreshRole().catch(() => {});
        setWanted(null);
      })
      .catch((e) => setCodeError(serverText(e)));
  };

  const confirmDelete = () =>
    Alert.alert(t('settings.delete'), t('settings.delete.body'), [
      { text: t('settings.delete.keep'), style: 'cancel' },
      {
        text: t('settings.delete.go'),
        style: 'destructive',
        onPress: () =>
          // A sign-in from the last ten minutes first (111), so nothing goes if the server
          // would refuse; then every file in your folder (afterwards nobody can reach them),
          // an Apple account is unlinked from Apple, then the account itself (data/safety.ts).
          signedInRecently()
            .then((fresh) => {
              if (!fresh) throw new Error('sign in again first');
            })
            .then(() => removePhoto())
            .then(() => deleteEverything())
            .then((done) => (done ? signOut().then(() => router.replace('/')) : undefined))
            .catch((e) => Alert.alert(t('settings.delete.failed'), serverText(e))),
      },
    ]);

  // Proving it is you (111): a sign-in from the last ten minutes goes straight to the
  // question; otherwise the password, or Google or Apple again (auth/reauth.ts).
  const startDelete = () =>
    signedInRecently()
      .then((fresh) =>
        fresh ? confirmDelete() : hasPassword().then((has) => (has ? setAsk('verify') : signInAgain().then((ok) => (ok ? confirmDelete() : undefined)))),
      )
      .catch((e) => Alert.alert(t('settings.delete.failed'), serverText(e)));

  const doExport = () =>
    exportToFile()
      .then((name) => Platform.OS === 'web' && Alert.alert(t('settings.export.title'), t('settings.export.body', { name })))
      .catch((e) => Alert.alert(t('settings.export.failed'), serverText(e)));

  const soundName = genres.find((g) => g.id === ambient.genre)?.label ?? ambient.genre;
  const hidden = settings?.kept_visibility === 'private';
  const name = (profile?.display_name ?? session?.user.email?.split('@')[0] ?? t('account.you')).toLowerCase();
  const under = [profile?.handle ? `@${profile.handle}` : null, profile?.city_name ?? Storage.getItemSync('city.name')]
    .filter(Boolean)
    .map((s) => upperData(String(s)))
    .join(' · ');
  // Privacy and notifications only exist with an account (null otherwise).
  const privacy = session ? (
          <>
            <Panel>
              <Row
                label={t('settings.kept')}
                hint={hidden ? t('settings.kept.private') : t('settings.kept.friends')}
                right={<Value text={settings ? (hidden ? t('settings.vis.private') : t('settings.vis.friends')) : '…'} more />}
                onPress={settings ? () => setSheet('kept') : undefined}
              />
              <Row
                label={t('settings.findable')}
                hint={t('settings.findable.hint')}
                right={<Switch on={settings?.discoverable ?? true} />}
                onPress={() => patch({ discoverable: !(settings?.discoverable ?? true) })}
              />
              {TAP_ON && tapSupported() ? <Row label={t('tap.setting')} hint={t('tap.setting.hint')} right={<Switch on={tapOn} />} onPress={() => setTapOn(!tapOn)} /> : null}
            </Panel>
            <Section title={t('block.list')} />
            <Panel>
              {blocked === null ? (
                <Row label="…" />
              ) : blocked.length ? (
                blocked.map((b) => (
                  <Row
                    key={b.id}
                    label={blockedName(b) ?? t('block.someone')}
                    right={<Value text={t('block.undo')} />}
                    onPress={() => confirmUnblock(b)}
                  />
                ))
              ) : (
                <Row label={t('block.none')} />
              )}
            </Panel>
          </>
        ) : null;
  const notify = session && !isAnonymous ? (
          <>
            {push !== 'granted' ? (
              <Panel>
                {push === 'unsupported' ? (
                  <Row label={t('notify.unsupported')} hint={t('notify.unsupported.hint')} />
                ) : (
                  <Row
                    label={t('notify.allow')}
                    hint={push === 'denied' ? t('notify.allow.off') : t('notify.allow.hint')}
                    right={<Mark kind={push === 'denied' ? 'out' : 'more'} />}
                    onPress={allowPush}
                  />
                )}
              </Panel>
            ) : null}
            <Text style={styles.note}>{t('notify.quiet')}</Text>
            {NOTIFY.map((group) => (
              <View key={group.title}>
                <Section title={t(group.title)} />
                <Panel>
                  {group.rows.map(({ key, label, hint }) => (
                    <Row key={key} label={t(label)} hint={t(hint)} right={<Switch on={settings?.[key] ?? true} />} onPress={() => patch({ [key]: !(settings?.[key] ?? true) })} />
                  ))}
                </Panel>
              </View>
            ))}
          </>
        ) : null;
  const version = `${Constants.expoConfig?.version ?? '0.1.0'} · ${Constants.executionEnvironment === ExecutionEnvironment.StoreClient ? 'expo go' : 'build'}`;

  return (
    <View style={styles.root}>
      <StatusBar style={barStyle} />
      <EdgeBack />
      <PullDownScroll
        header={
          <View style={styles.band}>
            <Text style={styles.title}>{t(TITLES[section ?? 'home'])}</Text>
            <SoundCorner />
          </View>
        }
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        {!section ? (
          <>
        {/* Profile card: edits the profile when signed in, otherwise opens sign-up. */}
        <Pressable
          onPress={() => router.push(session && !isAnonymous ? '/profile' : '/signup')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        >
          <PhotoBox uri={photo} size={52} onError={() => photo && broken(photo)} />
          <View style={styles.cardText}>
            <Text style={styles.cardName} numberOfLines={1}>
              {session ? name : t('account.you')}
            </Text>
            <Text style={styles.cardUnder} numberOfLines={1}>
              {session && !isAnonymous ? under || up(t('account.noHandle')) : up(isAnonymous ? t('word.guest') : t('settings.guest.hint'))}
            </Text>
          </View>
          <Value text={session && !isAnonymous ? t('settings.edit') : t('word.signup')} more />
        </Pressable>

        {/* The groups: a row each, with what is inside as its hint. */}
        <Panel>
          <Row label={t('settings.app')} hint={[t('lang.label'), t('settings.music'), t('settings.genre')].join(' · ')} right={<Value text={langNames[lang]} more />} onPress={() => openSection('app')} />
          {session ? <Row label={t('settings.privacy')} hint={[t('settings.kept'), t('settings.findable'), t('block.list')].join(' · ')} right={<Mark kind="more" />} onPress={() => openSection('privacy')} /> : null}
          {session && !isAnonymous ? <Row label={t('notify.title')} hint={NOTIFY.map((g) => t(g.title)).join(' · ')} right={<Mark kind="more" />} onPress={() => openSection('notify')} /> : null}
          <Row label={t('settings.account')} hint={session?.user.email ?? (isAnonymous ? t('word.guest') : t('word.signup'))} right={<Mark kind="more" />} onPress={() => openSection('account')} />
          <Row label={t('settings.about')} hint={[t('settings.intro'), t('settings.credits'), t('settings.privacy.link')].join(' · ')} right={<Mark kind="more" />} onPress={() => openSection('about')} />
        </Panel>
          </>
        ) : null}
        {section === 'app' ? (
          <>
        <Panel>
          <Row label={t('lang.label')} hint={t('lang.hint')} right={<Value text={langNames[lang]} more />} onPress={() => setSheet('locale')} />
          <Row label={t('settings.music')} right={<Switch on={ambient.on} />} onPress={ambient.toggle} />
          <Row label={t('settings.genre')} hint={t('settings.genre.hint')} right={<Value text={soundName} more />} onPress={() => setSheet('sound')} />
          <Row label={t('onboard.replay')} hint={t('onboard.replay.hint')} right={<Mark kind="more" />} onPress={() => router.push('/onboard')} />
          <Row label={t('accent.label')} hint={t('accent.hint')} right={<View style={styles.swatchRow}><View style={[styles.swatch, { backgroundColor: colors.spot }]} /><Value text={tx('accent.' + currentAccent(), currentAccent())} more /></View>} onPress={() => setSheet('accent')} />
          <Row label={t('theme.label')} hint={t('theme.hint')} right={<Value text={t(currentTheme() === 'light' ? 'theme.light' : 'theme.dark')} more />} onPress={() => setSheet('theme')} />
        </Panel>

          </>
        ) : null}
        {section === 'privacy' ? privacy : null}
        {section === 'notify' ? notify : null}
        {section === 'account' ? (
          <>
        <Panel>
          {isAnonymous ? <Row label={t('settings.finish')} hint={t('settings.finish.hint')} right={<Mark kind="more" />} onPress={() => router.push('/signup')} /> : null}
          <Row
            label={t('settings.email')}
            hint={session && !isAnonymous ? t('settings.email.change') : undefined}
            right={<Value text={session?.user.email ?? (isAnonymous ? t('word.guest') : t('word.none'))} more={!!session && !isAnonymous} />}
            onPress={session && !isAnonymous ? () => setAsk('email') : undefined}
          />
          {session && !isAnonymous ? <Row label={t('settings.password')} hint={t('settings.password.hint')} right={<Mark kind="more" />} onPress={() => hasPassword().then((has) => setAsk(has ? 'current' : 'password'))} /> : null}
          {session && !isAnonymous ? (
            <Row
              label={t('settings.type')}
              hint={given ? t('settings.type.given') : t('settings.type.hint')}
              right={<Value text={typeName(accountType)} more={!given} />}
              onPress={given ? undefined : () => setSheet('type')}
            />
          ) : null}
          {DJS_ON && accountType === 'dj' ? (
            <Row label={t('staff.mydj')} hint={t('staff.mydj.hint')} right={<Mark kind="more" />} onPress={() => router.push({ pathname: '/panel/dj', params: { mine: '1' } })} />
          ) : null}
          {session ? <Row label={t('settings.export')} hint={t('settings.export.hint')} right={<Mark kind="more" />} onPress={doExport} /> : null}
          {session && !isAnonymous ? <Row label={t('word.signout')} onPress={() => signOut().then(forgetPhoto).then(() => router.replace('/'))} /> : null}
          {session && !isAnonymous ? <Row label={t('settings.signout.all')} hint={t('settings.signout.all.hint')} onPress={() => signOut(true).then(forgetPhoto).then(() => router.replace('/'))} /> : null}
          {!session ? <Row label={t('word.signup')} right={<Mark kind="more" />} onPress={() => router.push('/signup')} /> : null}
          {isAnonymous ? (
            <Row
              label={t('settings.leave')}
              hint={t('settings.leave.hint')}
              onPress={() =>
                Alert.alert(t('settings.leave'), t('settings.leave.body'), [
                  { text: t('settings.leave.stay'), style: 'cancel' },
                  { text: t('settings.leave.go'), style: 'destructive', onPress: () => signOut().then(forgetPhoto).then(() => router.replace('/')) },
                ])
              }
            />
          ) : null}
        </Panel>

        {/* Deletion sits in its own box in red, so it is never tapped by accident. */}
        {session ? (
          <Panel>
            <Row danger label={t('settings.delete')} hint={t('settings.delete.hint')} onPress={startDelete} />
          </Panel>
        ) : null}

          </>
        ) : null}
        {section === 'about' ? (
          <>
        <Panel>
          {FILM_ON ? (
          <Row
            label={t('settings.intro')}
            hint={t('settings.intro.hint')}
            right={<Mark kind="more" />}
            onPress={() => {
              Storage.removeItemSync('intro.seen');
              router.push('/film');
            }}
          />
          ) : null}
          {TIPS_ON ? (
          <Row
            label={t('tips.reset')}
            hint={t('tips.reset.hint')}
            onPress={() => {
              resetTips();
              Alert.alert(t('tips.reset'), t('tips.reset.done'));
            }}
          />
          ) : null}
          {/* The site's help and feedback pages had no way in from the app (C5, 20.10.2026). */}
          <Row label={t('settings.help')} hint={t('settings.help.hint')} right={<Mark kind="out" />} onPress={() => Linking.openURL(SITE + 'help/')} />
          <Row label={t('settings.feedback')} hint={t('settings.feedback.hint')} right={<Mark kind="more" />} onPress={feedback.open} />
          <Row label={t('settings.web')} hint={t('settings.web.hint')} right={<Mark kind="out" />} onPress={() => Linking.openURL(SITE)} />
          <Row label={t('settings.credits')} hint={t('settings.credits.hint')} right={<Mark kind="more" />} onPress={() => router.push('/credits')} />
          <Row label={t('settings.privacy.link')} hint={t('settings.privacy.hint')} right={<Mark kind="out" />} onPress={() => Linking.openURL('https://kurtkurtkurt-del.github.io/afterhours/datenschutz/')} />
        </Panel>

          </>
        ) : null}

        {!section || section === 'about' ? (
        <View style={styles.foot}>
          <Logo size={20} />
          <Text style={styles.version}>{`${up(t('settings.version'))} ${upperData(version)}`}</Text>
        </View>
        ) : null}

        <BackButton inline />
      </PullDownScroll>

      <PickerSheet
        open={sheet === 'kept'}
        title={t('settings.kept')}
        options={[
          { id: 'friends', label: t('settings.kept.friends') },
          { id: 'private', label: t('settings.kept.private') },
        ]}
        selected={settings?.kept_visibility ?? null}
        onSelect={(id) => patch({ kept_visibility: id as Settings['kept_visibility'] })}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        open={sheet === 'type'}
        title={t('settings.type')}
        options={ACCOUNT_TYPES.filter((a) => a.id === 'user' || a.id === 'dj')}
        selected={accountType}
        onSelect={(id) => {
          if (id === accountType) return;
          setCodeError(null);
          setWanted(id as AccountType);
        }}
        onClose={() => setSheet(null)}
      />
      <DoorCode
        key={wanted ?? 'none'}
        open={wanted !== null}
        title={t('settings.type.code', { type: typeName(wanted) })}
        error={codeError}
        onSubmit={submitCode}
        onClose={() => setWanted(null)}
      />
      <PickerSheet
        open={sheet === 'sound'}
        title={t('settings.sound')}
        options={genres}
        selected={ambient.genre}
        onSelect={(id) => ambient.setGenre(id as Genre)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        open={sheet === 'locale'}
        title={t('lang.label')}
        options={langs.map((id) => ({ id, label: langNames[id] }))}
        selected={lang}
        onSelect={(id) => setLang(id as Lang)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        open={sheet === 'theme'}
        title={t('theme.label')}
        options={[{ id: 'light', label: t('theme.light') }, { id: 'dark', label: t('theme.dark') }]}
        selected={currentTheme()}
        onSelect={(id) => {
          setSheet(null);
          chooseTheme(id as 'light' | 'dark', { title: t('theme.reload'), body: t('theme.reload.body'), go: t('accent.reload.go'), later: t('accent.reload.later') });
        }}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        open={sheet === 'accent'}
        title={t('accent.label')}
        options={(Object.keys(ACCENTS) as AccentId[]).map((id) => ({ id, label: `● ${tx('accent.' + id, id)}` }))}
        selected={currentAccent()}
        onSelect={(id) => {
          setSheet(null);
          chooseAccent(id as AccentId, { title: t('accent.reload'), body: t('accent.reload.body'), go: t('accent.reload.go'), later: t('accent.reload.later') });
        }}
        onClose={() => setSheet(null)}
      />
      {feedback.sheet}
      <CodeSheet
        key={ask ?? 'shut'}
        open={ask !== null}
        title={ask === 'email' ? t('settings.email.new') : ask === 'current' ? t('settings.password.current') : ask === 'verify' ? t('settings.delete.verify') : t('settings.password.new')}
        go={t('word.save')}
        error={askError}
        secure={ask !== 'email'}
        keyboardType={ask === 'email' ? 'email-address' : 'default'}
        onSubmit={submitAsk}
        onClose={() => {
          setAsk(null);
          setAskError(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  swatchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 14, height: 14, borderRadius: 7 },
  root: { flex: 1, backgroundColor: colors.ink },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: brand.top + 40, backgroundColor: colors.ink, zIndex: 2 },
  title: { position: 'absolute', top: brand.top, left: 0, right: 0, textAlign: 'center', fontFamily: fonts.medium, fontSize: brand.smallSize, letterSpacing: -0.3, color: colors.paper },
  body: { paddingTop: brand.top + 56, paddingHorizontal: brand.left },
  pressed: { opacity: 0.6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderWidth: 1, borderColor: colors.ink3, borderRadius: radius.md },
  cardText: { flex: 1, gap: 3 },
  cardName: { fontFamily: fonts.medium, fontSize: 20, letterSpacing: -0.4, color: colors.paper },
  cardUnder: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.2, color: colors.mute },
  note: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, color: colors.mute, marginTop: 10 },
  foot: { alignItems: 'center', gap: 6, marginTop: 36, marginBottom: 28 },
  version: { fontFamily: fonts.regular, fontSize: 10, letterSpacing: 1.6, color: colors.meta },
});

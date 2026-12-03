// first: on a wide web window the app stands in a phone-wide column (lib/webFrame.ts)
import '@/lib/webFrame';
import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { Platform, Text, View } from 'react-native';
import { NavigationBar } from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import {
  useFonts,
  InterTight_400Regular,
  InterTight_500Medium,
  InterTight_600SemiBold,
} from '@expo-google-fonts/inter-tight';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import * as Sentry from '@sentry/react-native';
// the boundary can sit outside the language provider: read the language directly
import { t as tNow } from '@/i18n/core';
import { colors } from '@/theme/tokens';
import { AmbientProvider } from '@/audio/AmbientContext';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { LanguageProvider, useLang } from '@/i18n';
import { usePushRegistration, usePushRouting } from '@/lib/push';
import GenrePicker from '@/components/GenrePicker';
import OfflineBar from '@/components/OfflineBar';
import TermsGate from '@/components/TermsGate';
import DialogHost from '@/components/DialogHost';
import InstallHint from '@/components/InstallHint';
import { installDialogs } from '@/lib/dialog';
import UpdateGate from '@/components/UpdateGate';
import NoticeSheet from '@/components/NoticeSheet';
import WebSides from '@/components/WebSides';
import { catchErrors, logError } from '@/data/safety';
import { startOffline } from '@/lib/offline';
import '@/data/jobs';
import { startWarm } from '@/data/warm';
import PillAction from '@/components/PillAction';
import { TapBridge } from '@/lib/tap';
import { TAP_ON } from '@/content/flags';

// Every Alert.alert opens the app's own sheet (lib/dialog.ts, components/DialogHost.tsx), on the web too.
installDialogs();

// Watch connectivity and flush queued writes as soon as the app starts.
startOffline();
startWarm();
// Uncaught errors are written to client_errors (51_safety.sql) for the admin.
catchErrors();

// Keep the native splash up until fonts load so the hand-off is invisible.
SplashScreen.preventAutoHideAsync();
// Expo Go uses its own splash; setOptions is a no-op there and logs a warning.
if (Constants.executionEnvironment !== ExecutionEnvironment.StoreClient) {
  SplashScreen.setOptions({ fade: true, duration: 250 });
}

// Crashes and unhandled errors go to Sentry when a DSN is set (F35, 20.10.2026):
// EXPO_PUBLIC_SENTRY_DSN in app/.env, organization and project in app.json. Without a
// DSN nothing is sent and nothing changes; log_error (51) keeps the hand-written lines.
const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? '';
Sentry.init({ dsn: SENTRY_DSN, enabled: !!SENTRY_DSN && !__DEV__, tracesSampleRate: 0.1, sendDefaultPii: false });

function RootLayout() {
  const [fontsIn, fontError] = useFonts({ InterTight_400Regular, InterTight_500Medium, InterTight_600SemiBold, JetBrainsMono_400Regular, ArchivoLogo: require('../../assets/fonts/ArchivoLogo.ttf') });

  // A font that fails to load, or takes too long, must not keep the splash up for good
  // (owner, 22.10.2026: the opening sometimes hung): after 6 s the app goes on with the
  // system face.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 6000);
    return () => clearTimeout(t);
  }, []);
  const loaded = fontsIn || !!fontError || waited;
  useEffect(() => {
    if (loaded) SplashScreen.hideAsync().catch(() => {});
  }, [loaded]);

  // Hide Android's system navigation bar; a swipe up reveals it temporarily.
  useEffect(() => {
    if (Platform.OS === 'android') NavigationBar.setHidden(true);
  }, []);

  // Black, like the splash, while fonts load (owner, 03.12.2026: the entry is all black).
  if (!loaded) return <View style={{ flex: 1, backgroundColor: '#000000' }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <AuthProvider>
    <LanguageProvider>
    <AmbientProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          // Pushed pages (night, dj, room, settings…) slide in from the right and back out on return.
          // Back navigation is the edge swipe in BackButton; the native gesture is disabled.
          animation: 'ios_from_right',
          animationDuration: 320,
          gestureEnabled: false,
          contentStyle: { backgroundColor: colors.ink },
        }}
      >
        {/* Flow changes (entry, sign-up, film, arriving at the tabs) cross-fade instead of sliding. */}
        {['index', '(tabs)', 'signup', 'welcome', 'onboard', 'film', 'explore', 'auth-callback'].map((name) => (
          <Stack.Screen key={name} name={name} options={{ animation: 'fade', animationDuration: 400 }} />
        ))}
      </Stack>
      <PushBridge />
      {TAP_ON ? <TapBridge /> : null}
      <GenrePicker />
      <OfflineBar />
      <NoticeSheet />
      <TermsGate />
      <UpdateGate />
      <DialogHost />
      <WebSides />
      <InstallHint />
    </AmbientProvider>
    </LanguageProvider>
    </AuthProvider>
    </GestureHandlerRootView>
  );
}

// Registers the phone for push once there is an account (again when the language
// changes, so notifications follow it) and opens the screen a tapped notification names.
function PushBridge() {
  const { session, isAnonymous } = useAuth();
  const { lang } = useLang();
  usePushRegistration(!!session && !isAnonymous, lang);
  usePushRouting();
  return null;
}

// A screen that throws: the error is logged and the page offers to try again instead
// of a blank screen (expo-router renders this in place of the route).
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  return <Crashed error={error} retry={retry} />;
}
function Crashed({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => {
    logError(error, 'screen', true);
    Sentry.captureException(error);
  }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 18 }}>
      <Text style={{ fontFamily: 'InterTight_500Medium', fontSize: 22, color: colors.paper, textAlign: 'center' }}>{tNow('crash.title')}</Text>
      <Text style={{ fontFamily: 'JetBrainsMono_400Regular', fontSize: 11, color: colors.mute, textAlign: 'center' }} numberOfLines={3}>{error.message}</Text>
      <PillAction icon="retry" label={tNow('crash.retry')} onPress={() => retry()} />
    </View>
  );
}

export default Sentry.wrap(RootLayout);

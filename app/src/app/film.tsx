import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLang } from '@/i18n';
import { useAuth } from '@/auth/AuthContext';
import { colors, fonts, radius } from '@/theme/tokens';
import { brand } from '@/theme/layout';
import { closedUnless } from '@/lib/closed';
import { FILM_ON } from '@/content/flags';

// Intro film: "explore your city" plays it, then the sign-up screen follows. Someone
// signed in (settings → show the intro again) goes back where they came from instead.
// Third cut, 04.11.2026: written by hand in tools/film/film.html and built into
// assets/film/film.html by `npm run film` (one file: the app's photos, type and the
// beat inline, plays offline, 7 s, hard cuts to a techno beat). The app writes the language in before loading it.
// The film signals the end itself via postMessage('end'); if it never does,
// the timeout moves on. "Skip" is always available.
const FILM = require('../../assets/film/film.html');
const LONGEST = 60_000; // hard upper bound, whatever the film length

function FilmScreen() {
  const { t, lang } = useLang();
  // the language the film is loaded with (read once: the effect runs on mount only)
  const langAtStart = useRef(lang);
  const insets = useSafeAreaInsets();
  const [html, setHtml] = useState<string | null>(null);
  const left = useRef(false);
  const { session, isAnonymous } = useAuth();
  // Read when the film ends, not when it starts (the session may still be loading).
  const member = useRef(false);
  useEffect(() => {
    member.current = !!session && !isAnonymous;
  }, [session, isAnonymous]);

  const next = () => {
    if (left.current) return;
    left.current = true;
    if (member.current) {
      if (router.canGoBack()) router.back();
      else router.replace('/people');
    } else router.replace('/signup');
  };

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const asset = Asset.fromModule(FILM);
        await asset.downloadAsync();
        const text = await new File(asset.localUri ?? asset.uri).text();
        if (live) setHtml(text.replace('__LANG__', langAtStart.current));
      } catch {
        if (live) next(); // the film failed to load: do not wait
      }
    })();
    const timer = setTimeout(next, LONGEST);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar style="light" hidden />
      {html ? (
        <WebView
          source={{ html, baseUrl: '' }}
          originWhitelist={['*']}
          style={styles.web}
          javaScriptEnabled
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
          onMessage={(e) => e.nativeEvent.data === 'end' && next()}
          // a film that cannot load or whose page dies does not leave a blank screen
          onError={next}
          onRenderProcessGone={next}
          onContentProcessDidTerminate={next}
        />
      ) : null}
      <Pressable onPress={next} hitSlop={14} accessibilityRole="button" style={({ pressed }) => [styles.skip, { top: insets.top + 16 }, pressed && styles.pressed]}>
        <Text style={styles.skipText}>{t('film.skip')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  web: { flex: 1, backgroundColor: colors.ink },
  skip: { position: 'absolute', right: brand.left, backgroundColor: 'rgba(14,13,12,0.6)', borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: 14 },
  skipText: { fontFamily: fonts.regular, fontSize: 13, color: colors.onPhoto },
  pressed: { opacity: 0.6 },
});

// Closed for the minimum viable product (content/flags.ts).
export default closedUnless(FILM_ON, FilmScreen);

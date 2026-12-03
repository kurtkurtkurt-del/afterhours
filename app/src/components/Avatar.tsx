import { useState } from 'react';
import { StyleSheet, type ImageStyle, type StyleProp } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors } from '@/theme/tokens';

// The one face for people without a photograph: a plain head-and-shoulders silhouette
// in the ground's own tones, the same for everyone. Drawn on a 64 grid, filling the
// square; the parent clips it to a circle or a rounded corner. Reads from 18 to 400 px.
//
// `name` is accepted for the callers' sake and not used: there is one face, not one
// per name.
//
// FACE_SVG is the same drawing as a data URI, for faces drawn inside HTML (MapWeb).
const BG = colors.ink3;
const FIG = colors.ink2;

// bare: the figure alone, no ground behind it (for a cover that has its own ground).
export default function Avatar({ size, bare }: { name?: string | null; size: number; bare?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {bare ? null : <Rect width={64} height={64} fill={BG} />}
      <Circle cx={32} cy={25} r={11} fill={FIG} />
      <Path d="M11 64c0-13 9.5-21.5 21-21.5S53 51 53 64Z" fill={FIG} />
    </Svg>
  );
}

export const FACE_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${BG}"/><circle cx="32" cy="25" r="11" fill="${FIG}"/><path d="M11 64c0-13 9.5-21.5 21-21.5S53 51 53 64Z" fill="${FIG}"/></svg>`,
  );

// A person's photo, or the face above when there is none or it will not load (a file
// gone from the bucket leaves an empty circle otherwise). Fills its parent like the
// photo did: the parent keeps its size, border, ring and clipping.
export function Face({ uri, size, style }: { uri?: string | null; size: number; style?: StyleProp<ImageStyle> }) {
  const [bad, setBad] = useState<string | null>(null);
  if (uri && bad !== uri) return <Image source={{ uri }} style={style ?? StyleSheet.absoluteFill} contentFit="cover" onError={() => setBad(uri)} />;
  return <Avatar size={size} />;
}

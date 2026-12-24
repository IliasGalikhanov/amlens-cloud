import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Mask, Path, Pattern, Rect, Stop } from 'react-native-svg';

/** The console's faint 32px grid, fading out towards the bottom. Fills its parent. */
export function Grid({ color, id }: { color: string; id: string }) {
  return (
    <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width="100%" height="100%">
      <Defs>
        <Pattern id={`${id}-lines`} width={32} height={32} patternUnits="userSpaceOnUse">
          <Path d="M32 0H0V32" stroke={color} strokeWidth={1} fill="none" />
        </Pattern>
        <LinearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.35" stopColor="#fff" stopOpacity={1} />
          <Stop offset="1" stopColor="#fff" stopOpacity={0} />
        </LinearGradient>
        <Mask id={`${id}-mask`}><Rect width="100%" height="100%" fill={`url(#${id}-fade)`} /></Mask>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id}-lines)`} mask={`url(#${id}-mask)`} />
    </Svg>
  );
}

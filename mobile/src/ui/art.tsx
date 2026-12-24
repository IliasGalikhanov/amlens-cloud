import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { color, gradient } from '../theme';
import { Icon, type IconName } from './Icon';

const fill = [StyleSheet.absoluteFill, { pointerEvents: 'none' as const }];

/** The page background: a violet light in the top left corner of a near-black screen. */
export function Backdrop() {
  const { width, height } = useWindowDimensions();
  return (
    <Svg style={fill} width={width} height={height}>
      <Defs>
        <RadialGradient id="glow" gradientUnits="userSpaceOnUse" cx={width * 0.18} cy={height * 0.04} r={width * 1.15} fx={width * 0.18} fy={height * 0.04}>
          <Stop offset="0" stopColor={color.glow} stopOpacity={1} />
          <Stop offset="0.45" stopColor={color.glow} stopOpacity={0.42} />
          <Stop offset="1" stopColor={color.glow} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#glow)" />
    </Svg>
  );
}

/**
 * The bank card's picture: light over violet and two glass plates. Drawn for
 * 343x192 and cropped to its parent, whose size is measured: a size in percent
 * leaves the picture shifted on Android.
 */
export function CardArt() {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return (
    <View style={fill} onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
      {size.width > 0 && <CardPicture key={`${size.width}x${size.height}`} {...size} />}
    </View>
  );
}

function CardPicture({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 343 192" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id="base" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#1F1068" /><Stop offset="0.5" stopColor="#5730C4" /><Stop offset="1" stopColor="#2A1560" />
        </LinearGradient>
        <RadialGradient id="pink" gradientUnits="userSpaceOnUse" cx="270" cy="0" r="190" fx="270" fy="0">
          <Stop offset="0" stopColor="#A56BDD" stopOpacity={0.95} /><Stop offset="1" stopColor="#A56BDD" stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="blue" gradientUnits="userSpaceOnUse" cx="80" cy="190" r="170" fx="80" fy="190">
          <Stop offset="0" stopColor="#6A3BFF" stopOpacity={1} /><Stop offset="1" stopColor="#6A3BFF" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#fff" stopOpacity={0.34} /><Stop offset="1" stopColor="#fff" stopOpacity={0.04} />
        </LinearGradient>
      </Defs>
      <Rect width="343" height="192" fill="url(#base)" />
      <Rect width="343" height="192" fill="url(#pink)" />
      <Rect width="343" height="192" fill="url(#blue)" />
      <Rect x="222" y="18" width="150" height="112" rx="18" fill="url(#glass)" opacity={0.45} transform="rotate(32 222 18) translate(34 -8)" />
      <Rect x="222" y="40" width="160" height="118" rx="18" fill="url(#glass)" transform="rotate(32 222 40) translate(34 -8)" />
    </Svg>
  );
}

// A circle with a wavy edge, like a wax seal.
const sealPath = `${Array.from({ length: 168 }, (_, i) => {
  const angle = (i / 168) * 2 * Math.PI;
  const r = 44 + 3.2 * Math.cos(14 * angle);
  return `${i ? 'L' : 'M'}${(70 + r * Math.sin(angle)).toFixed(2)} ${(70 - r * Math.cos(angle)).toFixed(2)}`;
}).join('')}Z`;

export function Seal({ look, icon }: { look: keyof typeof gradient.seal; icon: IconName }) {
  const [from, to] = gradient.seal[look];
  return (
    <View style={s.seal}>
      <Svg style={fill} width={140} height={140} viewBox="0 0 140 140">
        <Defs><LinearGradient id={`seal-${look}`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={from} /><Stop offset="1" stopColor={to} /></LinearGradient></Defs>
        <Circle cx={70} cy={70} r={69} fill="#fff" opacity={0.05} />
        <Circle cx={70} cy={70} r={57} fill="#fff" opacity={0.06} />
        <Path d={sealPath} fill={`url(#seal-${look})`} />
      </Svg>
      <View><Icon name={icon} size={40} color="#fff" weight={2} /></View>
    </View>
  );
}

const s = StyleSheet.create({ seal: { width: 140, height: 140, alignItems: 'center', justifyContent: 'center' } });

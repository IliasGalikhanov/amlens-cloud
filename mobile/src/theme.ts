import { Platform, type TextStyle, type ViewStyle } from 'react-native';

/** Dark violet look of the app. Amber, green and red are kept for payment decisions, as in the console. */
export const color = {
  bg: '#06050B', glow: '#46309C',
  ink: '#FFFFFF', ink2: 'rgba(255,255,255,0.76)', ink3: 'rgba(255,255,255,0.58)',
  onLight: '#0B0814',
  surface: '#100D1C', surfaceHigh: '#1E1938', field: 'rgba(12,10,22,0.72)',
  line: 'rgba(255,255,255,0.08)', lineStrong: 'rgba(176,156,255,0.28)',
  violet: '#7B4DFF', violetInk: '#C4B5FF',
  approve: '#5EE0AE', review: '#FFC46B', decline: '#FF8F96',
} as const;

export const gradient = {
  violet: ['#9B7BFF', '#5A2FE0'],
  row: ['#1D1836', '#0D0B15'],
  nav: ['#251C52', '#100D1E'],
  seal: { approve: ['#8E6BF0', '#5B3FB0'], review: ['#FFC46B', '#C97A12'], decline: ['#FF7D86', '#B3263A'], neutral: ['#5C5490', '#37305F'] },
} as const;

export const space = { x1: 4, x2: 8, x3: 12, x4: 16, x5: 24, x6: 32, x7: 48 } as const;
export const radius = { card: 24, small: 18, pill: 999 } as const;

/** Montserrat stands in for Poppins, which has no Cyrillic. */
export const font = {
  light: 'Montserrat_300Light', regular: 'Montserrat_400Regular', medium: 'Montserrat_500Medium',
  semibold: 'Montserrat_600SemiBold', bold: 'Montserrat_700Bold',
  id: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

export const text = {
  caption: { fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: color.ink3 },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.ink2 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: color.ink },
  headline: { fontFamily: font.medium, fontSize: 18, lineHeight: 24, color: color.ink },
} satisfies Record<string, TextStyle>;

export const tabular: TextStyle = { fontVariant: ['tabular-nums'] };

export const card: ViewStyle = {
  backgroundColor: color.surface, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden',
};

export type Tone = 'approve' | 'review' | 'decline' | 'neutral' | 'accent';
export const tone: Record<Tone, { wash: string; ink: string }> = {
  approve: { wash: 'rgba(94,224,174,0.14)', ink: color.approve },
  review: { wash: 'rgba(255,196,107,0.14)', ink: color.review },
  decline: { wash: 'rgba(255,143,150,0.14)', ink: color.decline },
  neutral: { wash: 'rgba(176,156,255,0.14)', ink: color.violetInk },
  accent: { wash: 'rgba(123,77,255,0.18)', ink: color.violetInk },
};

import { Platform, type TextStyle, type ViewStyle } from 'react-native';

/** The console's design tokens (frontend/src/styles/tokens.css). Change them there first. */
export const color = {
  ink: '#1F2328', ink2: '#4B5563', ink3: '#6B7280',
  canvas: '#F7F8FA', surface: '#FFFFFF', surfaceSunk: '#F9FAFB',
  fill: '#F1F2F4', fillStrong: '#E5E7EB', line: '#E4E6EB',
  accent: '#3B82F6', accentStrong: '#2563EB', accentWash: '#EFF6FF',
  approve: '#00875A', approveWash: '#E3F6EE',
  review: '#E07B00', reviewInk: '#9A5200', reviewWash: '#FFF1DE',
  decline: '#D9363E', declineWash: '#FFE9E9',
  neutralWash: '#EEF0F4',
  onHero: '#FFFFFF', onHero2: 'rgba(255,255,255,0.76)',
} as const;

export const hero = ['#1B2FE8', '#5B2DF2', '#7A2CF5'] as const;

export const space = { x1: 4, x2: 8, x3: 12, x4: 16, x5: 24, x6: 32, x7: 48 } as const;
export const radius = { button: 6, card: 12, field: 16, picture: 28, pill: 999 } as const;

/** Static Inter files: a phone does not pick a weight out of a variable font. */
export const font = {
  light: 'Inter_300Light', regular: 'Inter_400Regular', medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold',
  id: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

export const text = {
  caption: { fontFamily: font.regular, fontSize: 12, lineHeight: 17, color: color.ink3 },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: color.ink2 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, letterSpacing: -0.16, color: color.ink },
  headline: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.25, color: color.ink },
  title: { fontFamily: font.bold, fontSize: 34, lineHeight: 40, letterSpacing: -0.95, color: color.ink },
} satisfies Record<string, TextStyle>;

export const tabular: TextStyle = { fontVariant: ['tabular-nums'] };

/** A white card: thin grey border and a small shadow. */
export const card: ViewStyle = {
  backgroundColor: color.surface, borderRadius: radius.card, borderWidth: 1, borderColor: color.line,
  boxShadow: '0 1px 3px rgba(0,0,0,0.07)',
};

export type Tone = 'approve' | 'review' | 'decline' | 'neutral' | 'accent';
export const tone: Record<Tone, { wash: string; ink: string }> = {
  approve: { wash: color.approveWash, ink: color.approve },
  review: { wash: color.reviewWash, ink: color.reviewInk },
  decline: { wash: color.declineWash, ink: color.decline },
  neutral: { wash: color.neutralWash, ink: color.ink2 },
  accent: { wash: color.accentWash, ink: color.accentStrong },
};

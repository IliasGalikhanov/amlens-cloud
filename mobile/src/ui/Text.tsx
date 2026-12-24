import { StyleSheet, Text as NativeText, TextInput as NativeTextInput, useWindowDimensions, type TextInputProps, type TextProps } from 'react-native';

// Large system fonts may grow the text a little, more would break the rows and
// pills. Android's extra font padding pushes Montserrat off the centre line.
const MAX_SCALE = 1.1;
const s = StyleSheet.create({ base: { includeFontPadding: false }, input: { includeFontPadding: false, textAlignVertical: 'center' } });

export const Text = ({ style, ...rest }: TextProps) => <NativeText maxFontSizeMultiplier={MAX_SCALE} {...rest} style={[s.base, style]} />;
export const TextInput = ({ style, ...rest }: TextInputProps) => <NativeTextInput maxFontSizeMultiplier={MAX_SCALE} {...rest} style={[s.input, style]} />;

/**
 * Font size at which `value` fits in one line of the screen without `margins`.
 * Counted here because adjustsFontSizeToFit is unreliable on Android.
 * 0.61 is the widest average character of our sums in Montserrat, in font sizes.
 */
export function useFitSize(value: string, size: number, margins: number): number {
  const { width, fontScale } = useWindowDimensions();
  return Math.min(size, Math.floor((width - margins) / (Math.max(value.length, 1) * 0.61 * Math.min(fontScale, MAX_SCALE))));
}

/** A sum of money in one line, smaller when it is long. */
export function Amount({ children, size, margins, style }: { children: string; size: number; margins: number; style?: TextProps['style'] }) {
  const fontSize = useFitSize(children, size, margins);
  return <Text numberOfLines={1} style={[style, { fontSize, lineHeight: Math.round(size * 1.36), fontVariant: ['tabular-nums'] }]}>{children}</Text>;
}

import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, space, text } from '../theme';

/** A scrolling page with the console's margins; `footer` stays above the keyboard. */
export function Screen({ title, onBack, onRefresh, footer, children }: {
  title?: string; onBack?: () => void; onRefresh?: () => void; footer?: ReactNode; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={s.fill} keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.content, { paddingTop: insets.top + space.x4 }]}
        refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={color.ink3} /> : undefined}
      >
        {onBack && (
          <Pressable accessibilityRole="button" onPress={onBack} hitSlop={12} style={s.back}>
            <Text style={s.backText}>← Назад</Text>
          </Pressable>
        )}
        {title && <Text accessibilityRole="header" style={text.title}>{title}</Text>}
        {children}
      </ScrollView>
      {footer && <View style={[s.footer, { paddingBottom: insets.bottom + space.x4 }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: space.x4, paddingBottom: space.x5, gap: space.x4 },
  back: { alignSelf: 'flex-start' },
  backText: { fontFamily: font.medium, fontSize: 15, color: color.accentStrong },
  footer: { paddingHorizontal: space.x4, paddingTop: space.x3, gap: space.x2 },
});

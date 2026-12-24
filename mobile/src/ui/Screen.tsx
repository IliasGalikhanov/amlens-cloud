import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardGap } from '../lib/keyboard';
import { color, font, gradient, radius, space } from '../theme';
import { RoundButton } from '.';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

const ios = Platform.OS === 'ios';
let fullHeight = 0; // of a page without the keyboard, the same for all pages

function useKeyboardHeight() {
  const [height, setHeight] = useState(() => (Keyboard.isVisible() ? Keyboard.metrics()?.height ?? 0 : 0));
  useEffect(() => {
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  return height;
}

/** A scrolling page below the phone's status bar. `footer` stays above the keyboard, `bar` floats over the content. */
export function Screen({ title, onBack, onRefresh, footer, bar, children }: {
  title?: string; onBack?: () => void; onRefresh?: () => void; footer?: ReactNode; bar?: ReactNode; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const [now, setNow] = useState(fullHeight);
  // iOS counts the home indicator in the keyboard's height, Android leaves its buttons out.
  const gap = keyboardGap(fullHeight, now, keyboard, ios ? 0 : insets.bottom);
  return (
    <View style={[s.fill, { paddingTop: insets.top, paddingBottom: gap }]}
      onLayout={({ nativeEvent: { layout } }) => { fullHeight = Math.max(fullHeight, layout.height); setNow(layout.height); }}>
      <ScrollView
        style={s.fill} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.content, !!bar && { paddingBottom: insets.bottom + 112 }]}
        refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={color.ink2} /> : undefined}
      >
        {(title || onBack) && (
          <View style={s.header}>
            {onBack && <View style={s.back}><RoundButton icon="back" label="Назад" onPress={onBack} /></View>}
            {title && <Text accessibilityRole="header" style={s.title}>{title}</Text>}
          </View>
        )}
        {children}
      </ScrollView>
      {footer && <View style={[s.footer, { paddingBottom: keyboard > 0 ? space.x3 : insets.bottom + space.x4 }]}>{footer}</View>}
      {bar && keyboard === 0 && (
        <LinearGradient colors={['rgba(6,5,11,0)', color.bg]} locations={[0, 0.45]} style={[s.bar, { paddingBottom: insets.bottom + space.x4 }]}>{bar}</LinearGradient>
      )}
    </View>
  );
}

export type Section = 'home' | 'transfer' | 'purchase' | 'history' | 'profile';
const sections: [Section, IconName, string][] = [
  ['home', 'home', 'Главная'], ['transfer', 'transfer', 'Перевод'], ['purchase', 'bag', 'Оплата'], ['history', 'list', 'История'], ['profile', 'person', 'Профиль'],
];

export function NavBar({ current, onGo }: { current: Section; onGo: (section: Section) => void }) {
  return (
    <LinearGradient colors={gradient.nav} style={s.nav}>
      {sections.map(([key, icon, label]) => {
        const on = key === current;
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => onGo(key)} style={s.navItem}>
            <LinearGradient colors={on ? gradient.violet : ['transparent', 'transparent']} style={s.navCircle}>
              <Icon name={icon} size={23} color={on ? '#fff' : color.ink2} />
            </LinearGradient>
          </Pressable>
        );
      })}
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: space.x5, paddingTop: space.x4, paddingBottom: space.x5, gap: 20 },
  header: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: 0, top: 0 },
  title: { fontFamily: font.regular, fontSize: 21, color: color.ink },
  footer: { paddingHorizontal: space.x5, paddingTop: space.x3, gap: space.x3 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.x5, alignItems: 'center', pointerEvents: 'box-none' },
  nav: { flexDirection: 'row', gap: space.x1, padding: 5, borderRadius: radius.pill, borderWidth: 1, borderColor: color.lineStrong, boxShadow: '0 12px 32px rgba(0,0,0,0.6)' },
  navItem: { width: 52, height: 52 },
  navCircle: { flex: 1, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});

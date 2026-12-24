import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import type { Payment } from '../api';
import { statusLabel, statusTone } from '../labels';
import { formatTime } from '../lib/format';
import { formatMoney } from '../lib/money';
import { card, color, font, hero, radius, space, tabular, text, tone, type Tone } from '../theme';
import { Icon, type IconName } from './Icon';

export { Icon } from './Icon';

export function Brand() {
  return (
    <View style={s.brand}>
      <LinearGradient colors={hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.mark}><View style={s.markLine} /></LinearGradient>
      <Text style={s.brandText}>AERO</Text>
    </View>
  );
}

type ButtonKind = 'ink' | 'primary' | 'plain';

export function Button({ title, onPress, kind = 'plain', icon, busy, disabled, style }: {
  title: string; onPress: () => void; kind?: ButtonKind; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const ink = kind === 'plain' ? color.ink : '#fff';
  const background = { ink: color.ink, primary: color.accent, plain: color.fill }[kind];
  const pressed = { ink: '#33373D', primary: color.accentStrong, plain: color.fillStrong }[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={(state) => [s.button, { backgroundColor: state.pressed ? pressed : background }, state.pressed && s.pressed, off && s.off, style]}
    >
      {busy ? <ActivityIndicator color={ink} /> : icon && <Icon name={icon} color={ink} />}
      <Text style={[s.buttonText, { color: ink }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, prefix, hint, error, style, ...input }: TextInputProps & { label: string; prefix?: string; hint?: string; error?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.inputBox, focused && s.inputFocused, !!error && { borderColor: color.decline }, input.editable === false && s.off]}>
        {prefix && <Text style={[text.body, { color: color.ink2 }]}>{prefix}</Text>}
        <TextInput
          accessibilityLabel={label} placeholderTextColor={color.ink3} {...input}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={[s.input, tabular, style]}
        />
      </View>
      {(error || hint) && <Text style={[text.small, { color: error ? color.decline : color.ink3 }]}>{error || hint}</Text>}
    </View>
  );
}

export function Notice({ tone: name, children }: { tone: Tone; children: ReactNode }) {
  return (
    <View accessibilityLiveRegion="polite" style={[s.notice, { backgroundColor: tone[name].wash }]}>
      <Text style={[text.small, { color: tone[name].ink }]}>{children}</Text>
    </View>
  );
}

export function StatusBadge({ status }: { status: Payment['status'] }) {
  const look = tone[statusTone[status]];
  return <View style={[s.badge, { backgroundColor: look.wash }]}><Text style={[s.badgeText, { color: look.ink }]}>{statusLabel[status]}</Text></View>;
}

export function Segmented<T extends string>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (value: T) => void }) {
  return (
    <View style={s.segmented}>
      {options.map(([key, title]) => (
        <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: key === value }} onPress={() => onChange(key)}
          style={[s.segment, key === value && s.segmentOn]}>
          <Text style={[s.segmentText, key === value && { color: color.ink }]}>{title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const paymentIcon = (p: Payment): IconName => (p.kind === 'purchase' ? 'bag' : p.direction === 'in' ? 'incoming' : 'transfer');

/** Payments as a grouped list: a white card with hairlines between rows. */
export function PaymentList({ items, onOpen }: { items: Payment[]; onOpen: (payment: Payment) => void }) {
  return (
    <View style={[card, s.list]}>
      {items.map((p, i) => {
        const incoming = p.direction === 'in';
        const look = tone[incoming ? 'approve' : 'neutral'];
        return (
          <Pressable key={p.id} accessibilityRole="button" onPress={() => onOpen(p)}
            style={(state) => [s.row, i > 0 && s.rowLine, state.pressed && { backgroundColor: color.surfaceSunk }]}>
            <View style={[s.rowIcon, { backgroundColor: look.wash }]}><Icon name={paymentIcon(p)} color={look.ink} /></View>
            <View style={s.rowText}>
              <Text numberOfLines={1} style={[text.body, { fontFamily: font.medium }]}>{p.title}</Text>
              <Text style={text.caption}>{p.kind === 'purchase' ? 'Покупка' : 'Перевод'} · {formatTime(p.created_at)}</Text>
            </View>
            <View style={s.rowEnd}>
              <Text style={[s.rowAmount, tabular, incoming && { color: color.approve }, p.status === 'rejected' && s.struck]}>
                {incoming ? '+' : '−'}{formatMoney(p.amount)}
              </Text>
              {p.status !== 'completed' && <StatusBadge status={p.status} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <View style={[card, s.empty]}>
      <Text style={text.headline}>{title}</Text>
      <Text style={[text.small, { textAlign: 'center' }]}>{body}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 24, height: 24, borderRadius: 8 },
  markLine: { position: 'absolute', left: 7, top: 14, width: 10, height: 2.5, backgroundColor: '#fff' },
  brandText: { fontFamily: font.bold, fontSize: 17, letterSpacing: 1, color: color.ink },

  button: { minHeight: 52, borderRadius: radius.field, paddingHorizontal: space.x4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.x2 },
  buttonText: { fontFamily: font.semibold, fontSize: 16, letterSpacing: -0.2 },
  pressed: { transform: [{ scale: 0.98 }] },
  off: { opacity: 0.45 },

  field: { gap: space.x2 },
  label: { fontFamily: font.medium, fontSize: 13, color: color.ink2 },
  inputBox: { flexDirection: 'row', alignItems: 'center', gap: space.x2, minHeight: 52, paddingHorizontal: space.x4, borderRadius: radius.field, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: color.fill },
  inputFocused: { backgroundColor: color.surface, borderColor: color.accent, boxShadow: '0 0 0 4px rgba(59,130,246,0.25)' },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },

  notice: { paddingVertical: 12, paddingHorizontal: space.x4, borderRadius: radius.field },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16 },

  segmented: { flexDirection: 'row', padding: 3, backgroundColor: color.fill, borderRadius: radius.button + 3 },
  segment: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radius.button },
  segmentOn: { backgroundColor: color.surface, boxShadow: '0 1px 3px rgba(0,0,0,0.12)' },
  segmentText: { fontFamily: font.semibold, fontSize: 13, color: color.ink2 },

  list: { overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.x3, minHeight: 68, paddingVertical: space.x3, paddingHorizontal: space.x4 },
  rowLine: { borderTopWidth: 1, borderTopColor: color.line },
  rowIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  rowEnd: { alignItems: 'flex-end', gap: 4 },
  rowAmount: { fontFamily: font.semibold, fontSize: 15, color: color.ink },
  struck: { color: color.ink3, textDecorationLine: 'line-through' },
  empty: { alignItems: 'center', gap: space.x2, padding: space.x6 },
});

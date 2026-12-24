import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import type { Payment } from '../api';
import { statusLabel, statusTone } from '../labels';
import { formatTime } from '../lib/format';
import { formatMoney } from '../lib/money';
import { card, color, font, gradient, radius, space, tabular, text, tone, type Tone } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text, TextInput } from './Text';

export { Icon } from './Icon';

/** The AERO mark in a violet circle. */
export function Mark({ size = 48 }: { size?: number }) {
  return (
    <LinearGradient colors={gradient.violet} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2 }}>
      <View style={{ position: 'absolute', left: size * 0.29, top: size * 0.56, width: size * 0.42, height: size * 0.105, backgroundColor: '#fff' }} />
    </LinearGradient>
  );
}

export function RoundButton({ icon, label, onPress, dot }: { icon: IconName; label: string; onPress: () => void; dot?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={(state) => [s.round, state.pressed && s.dim]}>
      <Icon name={icon} color={color.ink} />
      {dot && <View style={s.dot} />}
    </Pressable>
  );
}

/** The main action is a white pill with an arrow, the others are outlined. */
export function Button({ title, onPress, outline, busy, disabled }: { title: string; onPress: () => void; outline?: boolean; busy?: boolean; disabled?: boolean }) {
  const off = disabled || busy;
  const ink = outline ? color.violetInk : color.onLight;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={(state) => [s.button, outline && s.outline, state.pressed && s.dim, disabled && !busy && s.off]}
    >
      <Text style={[s.buttonText, { color: ink }]}>{title}</Text>
      {busy ? <ActivityIndicator color={ink} /> : !outline && <Icon name="arrow" size={22} color={ink} />}
    </Pressable>
  );
}

/** A quiet action under the main ones. */
export function Link({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" hitSlop={8} disabled={disabled} onPress={onPress} style={s.link}>
      <Text style={[text.body, { color: color.violetInk }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, prefix, icon, ...input }: TextInputProps & { label?: string; prefix?: string; icon?: IconName }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.field}>
      {label && <Text style={s.label}>{label}</Text>}
      <View style={[s.inputBox, focused && s.inputFocused, input.editable === false && s.off]}>
        {icon && <Icon name={icon} color={color.ink3} />}
        {prefix && <Text style={[text.body, { color: color.ink2 }]}>{prefix}</Text>}
        <TextInput
          accessibilityLabel={label ?? input.placeholder} placeholderTextColor={color.ink3} keyboardAppearance="dark" selectionColor={color.violet} {...input}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={[s.input, tabular]}
        />
      </View>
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

/** Tabs with a white line under the chosen one, from edge to edge of the screen. */
export function Tabs<T extends string>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (value: T) => void }) {
  return (
    <View style={s.tabs}>
      {options.map(([key, title]) => (
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: key === value }} onPress={() => onChange(key)} style={[s.tab, key === value && s.tabOn]}>
          <Text style={[s.tabText, key === value && { color: color.ink, fontFamily: font.medium }]}>{title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Chips({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (value: string) => void }) {
  return (
    <View style={s.chips}>
      {options.map(([key, title]) => (
        <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: key === value }} onPress={() => onChange(key)} style={[s.chip, key === value && s.chipOn]}>
          <Text numberOfLines={1} style={[s.chipText, tabular, key === value && { color: color.onLight, fontFamily: font.semibold }]}>{title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A dark pill with an icon in a circle: quick actions and links. */
export function Tile({ icon, title, body, onPress, style }: { icon: IconName; title: string; body?: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={(state) => [s.tile, state.pressed && s.dim, style]}>
      <LinearGradient colors={gradient.row} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[s.tileFill, !body && s.tileTight]}>
        <IconCircle icon={icon} />
        <View style={s.grow}>
          <Text numberOfLines={1} style={[text.body, { fontSize: 14, color: body ? color.ink : color.ink2 }]}>{title}</Text>
          {body && <Text numberOfLines={1} style={text.caption}>{body}</Text>}
        </View>
        {body && <Icon name="forward" color={color.ink2} />}
      </LinearGradient>
    </Pressable>
  );
}

function IconCircle({ icon, ink = color.ink, wash = 'rgba(150,125,255,0.18)' }: { icon: IconName; ink?: string; wash?: string }) {
  return <View style={[s.iconCircle, { backgroundColor: wash }]}><Icon name={icon} color={ink} /></View>;
}

/** People or shops to pick from, as circles in a row. */
export function Picks({ items, value, onPick }: { items: { key: string; title: string; icon?: IconName }[]; value: string; onPick: (key: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={s.bleed} contentContainerStyle={s.picks}>
      {items.map((item) => (
        <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: item.key === value }} onPress={() => onPick(item.key)} style={s.pick}>
          <LinearGradient colors={gradient.violet} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={[s.pickCircle, item.key === value && s.pickOn]}>
            {item.icon ? <Icon name={item.icon} size={24} color="#fff" /> : <Text style={s.pickLetters}>{initials(item.title)}</Text>}
          </LinearGradient>
          <Text numberOfLines={1} style={[text.caption, item.key === value && { color: color.ink }]}>{item.title}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const initials = (name: string) => name.split(/\s+/).map((word) => word[0]).join('').slice(0, 2).toUpperCase();

export const paymentIcon = (p: Payment): IconName => (p.kind === 'purchase' ? 'bag' : p.direction === 'in' ? 'incoming' : 'transfer');

export function PaymentList({ items, onOpen }: { items: Payment[]; onOpen: (payment: Payment) => void }) {
  return (
    <View style={card}>
      {items.map((p, i) => {
        const incoming = p.direction === 'in';
        const look = tone[incoming ? 'approve' : 'neutral'];
        return (
          <Pressable key={p.id} accessibilityRole="button" onPress={() => onOpen(p)}
            style={(state) => [s.row, i > 0 && s.rowLine, state.pressed && { backgroundColor: color.surfaceHigh }]}>
            <IconCircle icon={paymentIcon(p)} ink={look.ink} wash={look.wash} />
            <View style={s.grow}>
              <Text numberOfLines={1} style={[text.body, { fontFamily: font.medium }]}>{p.title}</Text>
              <Text numberOfLines={1} style={text.caption}>{p.kind === 'purchase' ? 'Покупка' : 'Перевод'} · {formatTime(p.created_at)}</Text>
            </View>
            <View style={s.rowEnd}>
              <Text numberOfLines={1} style={[s.rowAmount, tabular, incoming && { color: color.approve }, p.status === 'rejected' && s.struck]}>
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

export function Details({ rows }: { rows: [label: string, value: string, mono?: boolean][] }) {
  return (
    <View style={card}>
      {rows.map(([label, value, mono], i) => (
        <View key={label} style={[s.detail, i > 0 && s.rowLine]}>
          <Text style={text.small}>{label}</Text>
          <Text selectable style={[text.body, s.detailValue, mono && { fontFamily: font.id, fontSize: 13 }]}>{value}</Text>
        </View>
      ))}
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
  dim: { opacity: 0.75 },
  off: { opacity: 0.4 },
  grow: { flex: 1, minWidth: 0, gap: 1 },
  bleed: { flexGrow: 0, marginHorizontal: -space.x5 },

  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  dot: { position: 'absolute', top: 1, right: 1, width: 10, height: 10, borderRadius: 5, backgroundColor: color.review },

  button: { minHeight: 58, borderRadius: radius.pill, paddingHorizontal: space.x5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.x3, backgroundColor: '#fff' },
  outline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: color.lineStrong },
  buttonText: { fontFamily: font.medium, fontSize: 16 },

  link: { alignSelf: 'center', minHeight: 44, justifyContent: 'center' },

  field: { gap: space.x2 },
  label: { fontFamily: font.medium, fontSize: 13, color: color.ink2, marginLeft: space.x4 },
  inputBox: { flexDirection: 'row', alignItems: 'center', gap: space.x3, minHeight: 54, paddingHorizontal: 20, borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, backgroundColor: color.field },
  inputFocused: { borderColor: color.violetInk },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },

  notice: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: radius.small },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontFamily: font.medium, fontSize: 11, lineHeight: 16 },

  tabs: { flexDirection: 'row', marginHorizontal: -space.x5, borderBottomWidth: 1, borderBottomColor: color.line },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabOn: { borderBottomColor: '#fff' },
  tabText: { fontFamily: font.regular, fontSize: 14, color: color.ink2 },

  chips: { flexDirection: 'row', gap: space.x2 },
  chip: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  chipOn: { backgroundColor: '#fff', borderColor: '#fff' },
  chipText: { fontFamily: font.regular, fontSize: 13, color: color.ink2 },

  tile: { borderRadius: radius.pill, overflow: 'hidden', borderWidth: 1, borderColor: color.line },
  tileFill: { flexDirection: 'row', alignItems: 'center', gap: space.x3, minHeight: 58, paddingLeft: space.x2, paddingRight: space.x4 },
  tileTight: { gap: 10, paddingRight: space.x2 },
  iconCircle: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },

  picks: { paddingHorizontal: space.x5, gap: space.x3 },
  pick: { width: 72, alignItems: 'center', gap: 6 },
  pickCircle: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  pickOn: { borderColor: '#fff' },
  pickLetters: { fontFamily: font.semibold, fontSize: 16, color: '#fff' },

  row: { flexDirection: 'row', alignItems: 'center', gap: space.x3, minHeight: 70, paddingVertical: space.x3, paddingHorizontal: space.x4 },
  rowLine: { borderTopWidth: 1, borderTopColor: color.line },
  rowEnd: { alignItems: 'flex-end', gap: 4 },
  rowAmount: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  struck: { color: color.ink3, textDecorationLine: 'line-through' },
  detail: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.x4, minHeight: 52, paddingHorizontal: 20, paddingVertical: space.x3 },
  detailValue: { flexShrink: 1, textAlign: 'right', fontSize: 14 },
  empty: { alignItems: 'center', gap: space.x2, padding: space.x6 },
});

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Payment } from '../api';
import { useBank } from '../bank';
import { formatMoney } from '../lib/money';
import { color, font, radius, space, tabular, text } from '../theme';
import { Empty, Icon, Mark, Notice, PaymentList, RoundButton, Tile } from '../ui';
import { CardArt } from '../ui/art';
import { Screen, type Section } from '../ui/Screen';
import { Amount, Text } from '../ui/Text';

export function HomeScreen({ bar, onGo, onOpen }: { bar: ReactNode; onGo: (section: Section) => void; onOpen: (payment: Payment) => void }) {
  const { customer, payments, offline, refresh } = useBank();
  const waiting = payments?.find((p) => p.status === 'review' || p.status === 'processing');
  return (
    <Screen onRefresh={refresh} bar={bar}>
      <View style={s.top}>
        <Mark size={52} />
        <View style={s.hello}>
          <Text numberOfLines={1} style={text.headline}>С возвращением</Text>
          <Text numberOfLines={1} style={text.body}>{customer?.full_name ?? ' '}</Text>
        </View>
        <RoundButton icon="bell" label={waiting ? 'Операция на проверке' : 'История операций'} dot={!!waiting} onPress={() => (waiting ? onOpen(waiting) : onGo('history'))} />
      </View>

      {offline && <Notice tone="review">Нет связи с банком. Данные могли устареть.</Notice>}

      <View style={s.card}>
        <CardArt />
        <View>
          <View style={s.cardRow}>
            <Text style={[s.cardLabel, s.grow]}>Общий баланс</Text>
            <Text style={s.brand}>AERO</Text>
          </View>
          <Amount size={30} margins={96} style={s.balance}>{customer ? formatMoney(customer.balance) : '—'}</Amount>
        </View>
        <View style={s.cardRow}>
          <View style={s.grow}>
            <Text style={s.cardLabel}>Доступно</Text>
            <Text numberOfLines={1} style={[s.available, tabular]}>{customer ? formatMoney(customer.available) : '—'}</Text>
          </View>
          <Text style={[s.available, tabular]}>{customer ? `•• ${customer.account_number.slice(-4)}` : ''}</Text>
        </View>
      </View>

      <Text accessibilityRole="header" style={text.headline}>Быстрые действия</Text>
      <View style={s.tiles}>
        <Tile icon="transfer" title="Перевести" onPress={() => onGo('transfer')} style={s.tile} />
        <Tile icon="bag" title="Оплатить" onPress={() => onGo('purchase')} style={s.tile} />
      </View>

      <View style={s.section}>
        <Text accessibilityRole="header" style={text.headline}>Операции</Text>
        {!!payments?.length && (
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => onGo('history')} style={s.all}>
            <Text style={text.small}>Все</Text><Icon name="forward" size={16} color={color.ink2} />
          </Pressable>
        )}
      </View>
      {payments === null ? <Text style={text.small}>Загружаем…</Text>
        : payments.length === 0 ? <Empty title="Операций пока нет" body="Сделайте первый перевод или оплату" />
          : <PaymentList items={payments.slice(0, 5)} onOpen={onOpen} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.x3 },
  hello: { flex: 1, minWidth: 0 },
  card: { minHeight: 196, backgroundColor: '#3A2090', borderRadius: radius.card, padding: 22, justifyContent: 'space-between', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(214,196,255,0.45)' },
  cardRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.x3 },
  cardLabel: { fontFamily: font.regular, fontSize: 13, lineHeight: 20, color: 'rgba(255,255,255,0.86)' },
  balance: { fontFamily: font.semibold, color: color.ink },
  available: { fontFamily: font.medium, fontSize: 16, lineHeight: 24, color: color.ink },
  brand: { fontFamily: font.bold, fontSize: 15, letterSpacing: 1.2, color: color.ink },
  tiles: { flexDirection: 'row', gap: space.x3 },
  tile: { flex: 1 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  all: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});

import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Payment } from '../api';
import { useBank } from '../bank';
import { formatAccountNumber } from '../lib/format';
import { formatMoney, isZero } from '../lib/money';
import { color, font, hero, radius, space, tabular, text } from '../theme';
import { Brand, Button, Empty, Notice, PaymentList } from '../ui';
import { Grid } from '../ui/Grid';
import { Screen } from '../ui/Screen';

export function HomeScreen({ onTransfer, onPurchase, onHistory, onOpen }: {
  onTransfer: () => void; onPurchase: () => void; onHistory: () => void; onOpen: (payment: Payment) => void;
}) {
  const { customer, payments, offline, refresh, signOut } = useBank();
  return (
    <Screen onRefresh={refresh}>
      <View style={s.top}>
        <Brand />
        <Pressable accessibilityRole="button" hitSlop={12} onPress={signOut}><Text style={s.link}>Выйти</Text></Pressable>
      </View>

      {offline && <Notice tone="review">Нет связи с банком. Данные могли устареть.</Notice>}

      <LinearGradient colors={hero} locations={[0, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <Grid color="rgba(255,255,255,0.1)" id="hero" />
        <Text style={s.heroSmall}>{customer?.full_name ?? ' '}</Text>
        <View>
          <Text style={s.heroSmall}>Доступно</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.balance, tabular]}>{customer ? formatMoney(customer.available) : '—'}</Text>
          {customer && !isZero(customer.held) && <Text style={[s.heroSmall, tabular]}>На проверке {formatMoney(customer.held)}</Text>}
        </View>
        <Text style={s.account}>{customer ? formatAccountNumber(customer.account_number) : ' '}</Text>
      </LinearGradient>

      <View style={s.actions}>
        <Button kind="primary" icon="transfer" title="Перевести" onPress={onTransfer} style={s.action} />
        <Button icon="bag" title="Оплатить" onPress={onPurchase} style={[s.action, s.plain]} />
      </View>

      <View style={s.top}>
        <Text accessibilityRole="header" style={text.headline}>Последние операции</Text>
        {!!payments?.length && <Pressable accessibilityRole="button" hitSlop={12} onPress={onHistory}><Text style={s.link}>Все</Text></Pressable>}
      </View>
      {payments === null ? <Text style={text.small}>Загружаем…</Text>
        : payments.length === 0 ? <Empty title="Операций пока нет" body="Сделайте первый перевод или оплату" />
          : <PaymentList items={payments.slice(0, 5)} onOpen={onOpen} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  link: { fontFamily: font.medium, fontSize: 15, color: color.accentStrong },
  hero: { minHeight: 208, borderRadius: radius.picture, padding: space.x5, justifyContent: 'space-between', overflow: 'hidden' },
  heroSmall: { fontFamily: font.medium, fontSize: 13, lineHeight: 20, color: color.onHero2 },
  balance: { fontFamily: font.bold, fontSize: 38, lineHeight: 46, letterSpacing: -1.1, color: color.onHero },
  account: { fontFamily: font.id, fontSize: 13, color: color.onHero2 },
  actions: { flexDirection: 'row', gap: space.x3 },
  action: { flex: 1 },
  plain: { backgroundColor: color.fillStrong },
});

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, type Payment } from '../api';
import { useBank } from '../bank';
import { statusLabel, statusText, statusTone } from '../labels';
import { formatDateTime } from '../lib/format';
import { formatMoney } from '../lib/money';
import { card, color, font, space, tabular, text, tone } from '../theme';
import { Button, Icon, Notice, paymentIcon } from '../ui';
import type { IconName } from '../ui/Icon';
import { Screen } from '../ui/Screen';

const statusIcon: Record<Payment['status'], IconName> = { processing: 'clock', review: 'shield', completed: 'check', rejected: 'cross' };
const POLL_MS = 2000;

/** One payment. While it is undecided the screen follows it, so the analyst's decision shows up by itself. */
export function PaymentScreen({ initial, onClose }: { initial: Payment; onClose: () => void }) {
  const { token, refresh } = useBank();
  const [payment, setPayment] = useState(initial);
  const [offline, setOffline] = useState(false);
  const open = payment.status === 'processing' || payment.status === 'review';

  useEffect(() => {
    if (!open || !token) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await api.payment(token, initial.id);
        if (stopped) return;
        setOffline(false);
        setPayment(next);
        if (next.status === 'completed' || next.status === 'rejected') void refresh();
      } catch { if (!stopped) setOffline(true); }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [open, token, initial.id, refresh]);

  const look = tone[statusTone[payment.status]];
  const rows: [string, string][] = [
    [payment.kind === 'purchase' ? 'Магазин' : payment.direction === 'in' ? 'Отправитель' : 'Получатель', payment.title],
    ['Дата', formatDateTime(payment.created_at)],
    ...(payment.description ? [['Комментарий', payment.description] as [string, string]] : []),
    ['Номер операции', payment.id.slice(0, 8)],
  ];

  return (
    <Screen onBack={onClose} footer={<Button kind="ink" title="Готово" onPress={onClose} />}>
      <View style={s.head} accessibilityLiveRegion="polite">
        <View style={[s.icon, { backgroundColor: look.wash }]}><Icon name={statusIcon[payment.status]} size={32} color={look.ink} /></View>
        <Text style={[text.headline, { color: look.ink }]}>{statusLabel[payment.status]}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[s.amount, tabular]}>{payment.direction === 'in' ? '+' : '−'}{formatMoney(payment.amount)}</Text>
        <Text style={[text.body, s.explain]}>{statusText(payment)}</Text>
      </View>
      {offline && <Notice tone="review">Нет связи с банком. Статус обновится, когда она появится.</Notice>}
      <View style={card}>
        {rows.map(([label, value], i) => (
          <View key={label} style={[s.row, i > 0 && s.line]}>
            <Text style={text.small}>{label}</Text>
            <View style={s.value}>
              {i === 0 && <Icon name={paymentIcon(payment)} size={16} color={color.ink3} />}
              <Text style={[text.body, s.valueText, label === 'Номер операции' && { fontFamily: font.id, fontSize: 13 }]}>{value}</Text>
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { alignItems: 'center', gap: space.x2, paddingVertical: space.x5 },
  icon: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: space.x2 },
  amount: { fontFamily: font.bold, fontSize: 38, lineHeight: 46, letterSpacing: -1.1, color: color.ink },
  explain: { color: color.ink2, textAlign: 'center', maxWidth: 320 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.x4, minHeight: 52, paddingHorizontal: 20, paddingVertical: space.x3 },
  line: { borderTopWidth: 1, borderTopColor: color.line },
  value: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  valueText: { flexShrink: 1, textAlign: 'right' },
});

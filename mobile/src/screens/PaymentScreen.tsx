import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, type Payment } from '../api';
import { useBank } from '../bank';
import { statusLabel, statusText } from '../labels';
import { formatDateTime } from '../lib/format';
import { formatMoney } from '../lib/money';
import { color, font, gradient, space, text } from '../theme';
import { Button, Details, Notice } from '../ui';
import { Seal } from '../ui/art';
import type { IconName } from '../ui/Icon';
import { Screen } from '../ui/Screen';
import { Amount, Text } from '../ui/Text';

const statusIcon: Record<Payment['status'], IconName> = { processing: 'clock', review: 'shield', completed: 'check', rejected: 'cross' };
const statusSeal: Record<Payment['status'], keyof typeof gradient.seal> = { processing: 'neutral', review: 'review', completed: 'approve', rejected: 'decline' };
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

  const rows: [string, string, boolean?][] = [
    [payment.kind === 'purchase' ? 'Магазин' : payment.direction === 'in' ? 'Отправитель' : 'Получатель', payment.title],
    ['Дата', formatDateTime(payment.created_at)],
    ...(payment.description ? [['Комментарий', payment.description] as [string, string]] : []),
    ['Номер операции', payment.id.slice(0, 8), true],
  ];

  return (
    <Screen onBack={onClose} footer={<Button title="Готово" onPress={onClose} />}>
      <View style={s.head} accessibilityLiveRegion="polite">
        <Seal look={statusSeal[payment.status]} icon={statusIcon[payment.status]} />
        <Text accessibilityRole="header" style={s.status}>{statusLabel[payment.status]}</Text>
        <Amount size={34} margins={48} style={s.amount}>{`${payment.direction === 'in' ? '+' : '−'}${formatMoney(payment.amount)}`}</Amount>
        <Text style={[text.body, s.explain]}>{statusText(payment)}</Text>
      </View>
      {offline && <Notice tone="review">Нет связи с банком. Статус обновится, когда она появится.</Notice>}
      <Details rows={rows} />
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { alignItems: 'center', gap: space.x2, paddingBottom: space.x2 },
  status: { fontFamily: font.medium, fontSize: 24, lineHeight: 32, color: color.ink, marginTop: space.x4 },
  amount: { fontFamily: font.semibold, color: color.ink },
  explain: { color: color.ink2, textAlign: 'center', maxWidth: 320 },
});

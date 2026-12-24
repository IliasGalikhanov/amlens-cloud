import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError, type Payment } from '../api';
import { useBank } from '../bank';
import { errorMessage } from '../labels';
import { exceeds, formatMoney, groupInput, parseAmount } from '../lib/money';
import { formatPhone, groupPhone, phoneDigits, toPhone } from '../lib/phone';
import { useRecents } from '../recents';
import { card, color, font, space, tabular, text } from '../theme';
import { Button, Chips, Field, Notice, Picks } from '../ui';
import { CardArt } from '../ui/art';
import type { IconName } from '../ui/Icon';
import { Screen } from '../ui/Screen';
import { Amount, Text, TextInput, useFitSize } from '../ui/Text';

// The last one trips the "suspicious merchant" rule, for the demo.
const shops: { key: string; title: string; icon: IconName }[] = [
  { key: 'Кофейня', title: 'Кофейня', icon: 'cup' }, { key: 'Супермаркет', title: 'Продукты', icon: 'cart' }, { key: 'Casino', title: 'Casino', icon: 'dice' },
];
const sums: [string, string][] = ['1000', '5000', '50000', '600000'].map((value) => [groupInput(value), groupInput(value)]);

/** What the person is about to confirm. The key makes a repeated tap the same payment. */
interface Draft { key: string; phone: string; to: string; toHint: string; amount: string; note: string }

export function PayScreen({ kind, onBack, onDone }: { kind: Payment['kind']; onBack: () => void; onDone: (payment: Payment) => void }) {
  const { token, customer, refresh } = useBank();
  const transfer = kind === 'transfer';
  const { recents, remember } = useRecents(customer?.id);
  const [phone, setPhone] = useState('');
  const [shop, setShop] = useState('');
  const [sum, setSum] = useState('');
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false); // two quick taps arrive before `busy` is drawn

  const sumSize = useFitSize(sum, 42, 64);
  const amount = parseAmount(sum);
  const tooMuch = !!amount && !!customer && exceeds(amount, customer.available);
  const complete = !!amount && !tooMuch && (transfer ? phone.length === 10 : shop.trim().length > 0);

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try { await action(); } catch (caught) { setError(caught); } finally { running.current = false; setBusy(false); }
  }

  const review = () => run(async () => {
    if (!complete || !token || !amount) return;
    const target = transfer
      ? await api.recipient(token, toPhone(phone)).then((r) => ({ phone: r.phone, to: r.name, toHint: formatPhone(r.phone) }))
      : { phone: '', to: shop.trim(), toHint: 'Покупка' };
    setDraft({ key: randomUUID(), ...target, amount, note: transfer ? note.trim() : '' });
  });

  const confirm = () => run(async () => {
    if (!draft || !token) return;
    const payment = transfer
      ? await api.transfer(token, draft.key, { phone: draft.phone, amount: draft.amount, description: draft.note })
      : await api.purchase(token, draft.key, { merchant_name: draft.to, amount: draft.amount });
    if (transfer) remember({ phone: draft.phone, name: draft.to });
    void refresh();
    onDone(payment);
  });

  // The answer was lost: the payment may exist, and only the same key is safe to repeat.
  const unknown = !!draft && error instanceof ApiError && (error.status === 0 || error.status >= 500);

  if (draft) {
    return (
      <Screen title="Проверьте" onBack={busy || unknown ? undefined : () => { setDraft(null); setError(null); }}
        footer={<Button busy={busy} title={busy ? 'Проверяем операцию…' : unknown ? 'Повторить' : `${transfer ? 'Перевести' : 'Оплатить'} ${formatMoney(draft.amount)}`} onPress={confirm} />}>
        <View style={[card, s.summary]}>
          <Text style={text.small}>{transfer ? 'Получатель' : 'Магазин'}</Text>
          <Text style={text.headline}>{draft.to}</Text>
          <Text style={[text.small, tabular]}>{draft.toHint}</Text>
          <Amount size={34} margins={98} style={s.amount}>{formatMoney(draft.amount)}</Amount>
          {!!draft.note && <Text style={text.small}>{draft.note}</Text>}
        </View>
        {unknown
          ? <Notice tone="review">Банк не ответил, и неизвестно, прошла ли операция. Нажмите «Повторить»: дважды деньги не спишутся.</Notice>
          : error !== null ? <Notice tone="decline">{errorMessage(error)}</Notice>
            : <Notice tone="accent">Перед списанием операцию проверит антифрод-система.</Notice>}
        {unknown && !busy && <Button outline title="Закрыть и посмотреть историю" onPress={() => { void refresh(); onBack(); }} />}
      </Screen>
    );
  }

  return (
    <Screen title={transfer ? 'Перевод' : 'Оплата'} onBack={onBack}
      footer={<Button title="Продолжить" busy={busy} disabled={!complete} onPress={review} />}>
      {transfer ? (
        <>
          <Field label="Телефон получателя" prefix="+7" placeholder="701 123 45 67" keyboardType="phone-pad" editable={!busy}
            value={groupPhone(phone)} onChangeText={(value) => { setPhone(phoneDigits(value)); setError(null); }} />
          {recents.length > 0 && (
            <>
              <Text accessibilityRole="header" style={text.headline}>Недавние</Text>
              <Picks items={recents.map((r) => ({ key: phoneDigits(r.phone), title: r.name }))} value={phone}
                onPick={(key) => { if (!busy) { setPhone(key); setError(null); } }} />
            </>
          )}
        </>
      ) : (
        <>
          <Field label="Магазин" placeholder="Название" maxLength={100} editable={!busy} value={shop} onChangeText={setShop} />
          <Picks items={shops} value={shop} onPick={(key) => { if (!busy) setShop(key); }} />
        </>
      )}

      <View style={s.center}>
        <Text style={[text.body, { fontFamily: font.medium }]}>Сумма, ₸</Text>
        <TextInput accessibilityLabel="Сумма, ₸" placeholder="0" placeholderTextColor={color.ink3} keyboardType="decimal-pad" keyboardAppearance="dark"
          selectionColor={color.violet} editable={!busy} maxLength={15} value={sum} onChangeText={(value) => setSum(groupInput(value))}
          style={[s.sum, tabular, { fontSize: sumSize }, tooMuch && { color: color.decline }]} />
        {tooMuch && <Text accessibilityLiveRegion="polite" style={[text.small, { color: color.decline }]}>Недостаточно денег на счёте</Text>}
        {transfer && (
          <TextInput accessibilityLabel="Комментарий" placeholder="Комментарий (необязательно)" placeholderTextColor={color.ink3} keyboardAppearance="dark"
            selectionColor={color.violet} maxLength={140} editable={!busy} value={note} onChangeText={setNote} style={s.note} />
        )}
      </View>
      <Chips options={sums} value={sum} onChange={(value) => { if (!busy) setSum(value); }} />

      <Text accessibilityRole="header" style={text.headline}>Счёт списания</Text>
      <View style={[card, s.account]}>
        <View style={s.mini}><CardArt /></View>
        <View>
          <Text style={[text.body, { fontFamily: font.medium }]}>•• {customer?.account_number.slice(-4)}</Text>
          <Text style={[text.caption, tabular]}>{customer ? `Доступно ${formatMoney(customer.available)}` : ' '}</Text>
        </View>
      </View>
      {error !== null && <Notice tone="decline">{errorMessage(error)}</Notice>}
    </Screen>
  );
}

const s = StyleSheet.create({
  summary: { padding: space.x5, gap: space.x1, alignItems: 'center' },
  amount: { fontFamily: font.semibold, color: color.ink, marginTop: space.x3 },
  center: { alignItems: 'center', gap: space.x1, paddingVertical: space.x2 },
  sum: { alignSelf: 'stretch', textAlign: 'center', fontFamily: font.regular, height: 64, paddingVertical: 0, color: color.ink },
  note: { alignSelf: 'stretch', textAlign: 'center', fontFamily: font.regular, fontSize: 15, height: 44, paddingVertical: 0, color: color.ink },
  account: { flexDirection: 'row', alignItems: 'center', gap: space.x4, padding: space.x3 },
  mini: { width: 84, height: 50, borderRadius: 10, overflow: 'hidden' },
});

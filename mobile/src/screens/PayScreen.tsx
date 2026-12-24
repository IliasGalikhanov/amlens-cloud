import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api, ApiError, type Payment } from '../api';
import { useBank } from '../bank';
import { errorMessage } from '../labels';
import { exceeds, formatMoney, groupInput, parseAmount } from '../lib/money';
import { formatPhone, groupPhone, phoneDigits, toPhone } from '../lib/phone';
import { card, color, font, radius, space, tabular, text } from '../theme';
import { Button, Field, Notice } from '../ui';
import { Screen } from '../ui/Screen';

// The last one trips the "suspicious merchant" rule, for the demo.
const shops = ['Кофейня', 'Супермаркет', 'Casino'];

/** What the person is about to confirm. The key makes a repeated tap the same payment. */
interface Draft { key: string; to: string; toHint: string; amount: string; note: string }

export function PayScreen({ kind, onBack, onDone }: { kind: Payment['kind']; onBack: () => void; onDone: (payment: Payment) => void }) {
  const { token, customer, refresh } = useBank();
  const transfer = kind === 'transfer';
  const [phone, setPhone] = useState('');
  const [shop, setShop] = useState('');
  const [sum, setSum] = useState('');
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false); // two quick taps arrive before `busy` is drawn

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
      ? await api.recipient(token, toPhone(phone)).then((r) => ({ to: r.name, toHint: formatPhone(r.phone) }))
      : { to: shop.trim(), toHint: 'Покупка' };
    setDraft({ key: randomUUID(), ...target, amount, note: transfer ? note.trim() : '' });
  });

  const confirm = () => run(async () => {
    if (!draft || !token) return;
    const payment = transfer
      ? await api.transfer(token, draft.key, { phone: toPhone(phone), amount: draft.amount, description: draft.note })
      : await api.purchase(token, draft.key, { merchant_name: draft.to, amount: draft.amount });
    void refresh();
    onDone(payment);
  });

  // The answer was lost: the payment may exist, and only the same key is safe to repeat.
  const unknown = !!draft && error instanceof ApiError && (error.status === 0 || error.status >= 500);

  if (draft) {
    return (
      <Screen title="Проверьте" onBack={busy || unknown ? undefined : () => { setDraft(null); setError(null); }}
        footer={<Button kind="primary" busy={busy} title={busy ? 'Проверяем операцию…' : unknown ? 'Повторить' : `${transfer ? 'Перевести' : 'Оплатить'} ${formatMoney(draft.amount)}`} onPress={confirm} />}>
        <View style={[card, s.summary]}>
          <Text style={text.small}>{transfer ? 'Получатель' : 'Магазин'}</Text>
          <Text style={text.headline}>{draft.to}</Text>
          <Text style={[text.small, tabular]}>{draft.toHint}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.amount, tabular]}>{formatMoney(draft.amount)}</Text>
          {!!draft.note && <Text style={text.small}>{draft.note}</Text>}
        </View>
        {unknown
          ? <Notice tone="review">Банк не ответил, и неизвестно, прошла ли операция. Нажмите «Повторить»: дважды деньги не спишутся.</Notice>
          : error !== null ? <Notice tone="decline">{errorMessage(error)}</Notice>
            : <Notice tone="accent">Перед списанием операцию проверит антифрод-система.</Notice>}
        {unknown && !busy && <Button title="Закрыть и посмотреть историю" onPress={() => { void refresh(); onBack(); }} />}
      </Screen>
    );
  }

  return (
    <Screen title={transfer ? 'Перевод' : 'Оплата'} onBack={onBack}
      footer={<Button kind="primary" title="Продолжить" busy={busy} disabled={!complete} onPress={review} />}>
      {transfer ? (
        <Field label="Телефон получателя" prefix="+7" placeholder="701 123 45 67" keyboardType="phone-pad" editable={!busy}
          value={groupPhone(phone)} onChangeText={(value) => { setPhone(phoneDigits(value)); setError(null); }} />
      ) : (
        <>
          <Field label="Магазин" placeholder="Название" maxLength={100} editable={!busy} value={shop} onChangeText={setShop} />
          <View style={s.chips}>
            {shops.map((name) => (
              <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: shop === name }} onPress={() => setShop(name)}
                style={[s.chip, shop === name && { backgroundColor: color.accentWash }]}>
                <Text style={[s.chipText, shop === name && { color: color.accentStrong }]}>{name}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <Field label="Сумма, ₸" placeholder="0" keyboardType="decimal-pad" editable={!busy} style={s.sum}
        value={sum} onChangeText={(value) => setSum(groupInput(value))}
        error={tooMuch ? 'Недостаточно денег на счёте' : undefined}
        hint={customer ? `Доступно ${formatMoney(customer.available)}` : undefined} />
      {transfer && <Field label="Комментарий" placeholder="Необязательно" maxLength={140} editable={!busy} value={note} onChangeText={setNote} />}
      {error !== null && <Notice tone="decline">{errorMessage(error)}</Notice>}
    </Screen>
  );
}

const s = StyleSheet.create({
  summary: { padding: 20, gap: space.x1 },
  amount: { fontFamily: font.bold, fontSize: 38, lineHeight: 46, letterSpacing: -1.1, color: color.ink, marginTop: space.x3 },
  sum: { fontFamily: font.semibold, fontSize: 22 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.x2 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.x4, borderRadius: radius.pill, backgroundColor: color.neutralWash },
  chipText: { fontFamily: font.semibold, fontSize: 13, color: color.ink2 },
});

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api } from '../api';
import { useBank } from '../bank';
import { errorMessage } from '../labels';
import { groupPhone, phoneDigits, toPhone } from '../lib/phone';
import { color, font, space, text } from '../theme';
import { Brand, Button, Field, Notice, Segmented } from '../ui';
import { Screen } from '../ui/Screen';

type Mode = 'login' | 'register';

export function LoginScreen() {
  const { signIn, expired } = useBank();
  const [mode, setMode] = useState<Mode>('login');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const registering = mode === 'register';
  const complete = phone.length === 10 && pin.length >= 4 && (!registering || name.trim().length > 1);

  async function submit() {
    if (!complete || busy) return;
    setBusy(true);
    setError(null);
    try {
      signIn(await (registering ? api.register(toPhone(phone), name.trim(), pin) : api.login(toPhone(phone), pin)));
    } catch (caught) {
      setError(caught);
      setPin('');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Brand />
      <View style={s.heading}>
        <Text accessibilityRole="header" style={s.title}>{registering ? 'Откройте счёт' : 'Добро пожаловать'}</Text>
        <Text style={s.subtitle}>{registering ? 'Нужны только телефон, имя и PIN' : 'Войдите, чтобы переводить и платить'}</Text>
      </View>

      <Segmented<Mode> options={[['login', 'Вход'], ['register', 'Новый клиент']]} value={mode} onChange={(next) => { setMode(next); setError(null); }} />

      {expired && error === null && <Notice tone="review">Сессия закончилась. Войдите снова, чтобы продолжить.</Notice>}

      <Field label="Телефон" prefix="+7" placeholder="701 123 45 67" keyboardType="phone-pad" autoComplete="tel" editable={!busy}
        value={groupPhone(phone)} onChangeText={(value) => setPhone(phoneDigits(value))} />
      {registering && (
        <Field label="Имя и фамилия" placeholder="Алия Серикова" autoCapitalize="words" autoComplete="name" maxLength={100} editable={!busy}
          value={name} onChangeText={setName} />
      )}
      <Field label="PIN" placeholder="4–6 цифр" keyboardType="number-pad" secureTextEntry maxLength={6} editable={!busy}
        value={pin} onChangeText={(value) => setPin(value.replace(/\D/g, ''))} onSubmitEditing={submit} />

      {error !== null && <Notice tone="decline">{errorMessage(error)}</Notice>}
      <Button kind="ink" title={busy ? 'Подождите…' : registering ? 'Открыть счёт' : 'Войти'} busy={busy} disabled={!complete} onPress={submit} />
      <Text style={[text.caption, s.foot]}>Каждая операция проходит проверку антифрод-системы AERO</Text>
    </Screen>
  );
}

const s = StyleSheet.create({
  heading: { gap: space.x2, marginTop: space.x6, marginBottom: space.x2 },
  title: { fontFamily: font.light, fontSize: 38, lineHeight: 44, letterSpacing: -1.3, color: color.ink },
  subtitle: { ...text.body, fontSize: 17, color: color.ink3 },
  foot: { textAlign: 'center' },
});

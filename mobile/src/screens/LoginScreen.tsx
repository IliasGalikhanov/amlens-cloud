import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '../api';
import { useBank } from '../bank';
import { errorMessage } from '../labels';
import { groupPhone, phoneDigits, toPhone } from '../lib/phone';
import { color, font, space, text } from '../theme';
import { Button, Field, Link, Mark, Notice, Tabs } from '../ui';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';
import { AddressScreen } from './AddressScreen';

type Mode = 'login' | 'register';

/** The first sign-in on this phone. After it PinScreen asks for the PIN alone. */
export function LoginScreen() {
  const { signIn } = useBank();
  const [mode, setMode] = useState<Mode>('login');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [addressing, setAddressing] = useState(false);

  const registering = mode === 'register';
  const complete = phone.length === 10 && pin.length >= 4 && (!registering || name.trim().length > 1);

  async function submit() {
    if (!complete || busy) return;
    setBusy(true);
    setError(null);
    try {
      signIn(await (registering ? api.register(toPhone(phone), name.trim(), pin) : api.login(toPhone(phone), pin)), pin.length);
    } catch (caught) {
      setError(caught);
      if (caught instanceof ApiError && caught.code === 'phone_taken') setMode('login'); // the phone stays, only the PIN is missing
      setPin('');
      setBusy(false);
    }
  }

  if (addressing) return <AddressScreen onClose={() => { setAddressing(false); setError(null); }} />;
  return (
    <Screen>
      <View style={s.heading}>
        <View style={s.brand}><Mark size={44} /><Text style={s.brandText}>AERO</Text></View>
        <Text accessibilityRole="header" style={s.title}>{registering ? 'Откройте счёт' : 'Добро пожаловать'}</Text>
        <Text style={s.subtitle}>{registering ? 'Нужны только телефон, имя и PIN' : 'Войдите, чтобы переводить и платить'}</Text>
      </View>

      <Tabs<Mode> options={[['login', 'Вход'], ['register', 'Новый клиент']]} value={mode} onChange={(next) => { setMode(next); setError(null); }} />

      <Field label="Телефон" prefix="+7" placeholder="701 123 45 67" keyboardType="phone-pad" autoComplete="tel" editable={!busy}
        value={groupPhone(phone)} onChangeText={(value) => setPhone(phoneDigits(value))} />
      {registering && (
        <Field label="Имя и фамилия" placeholder="Алия Серикова" autoCapitalize="words" autoComplete="name" maxLength={100} editable={!busy}
          value={name} onChangeText={setName} />
      )}
      <Field label="PIN" placeholder="4–6 цифр" keyboardType="number-pad" secureTextEntry maxLength={6} editable={!busy}
        value={pin} onChangeText={(value) => setPin(value.replace(/\D/g, ''))} onSubmitEditing={submit} />

      {error !== null && <Notice tone="decline">{errorMessage(error)}</Notice>}
      <Button title={busy ? 'Подождите…' : registering ? 'Открыть счёт' : 'Войти'} busy={busy} disabled={!complete} onPress={submit} />
      <Text style={[text.caption, s.foot]}>Каждая операция проходит проверку антифрод-системы AERO</Text>
      <Link title="Адрес банка" disabled={busy} onPress={() => setAddressing(true)} />
    </Screen>
  );
}

const s = StyleSheet.create({
  heading: { gap: space.x2, marginTop: space.x4 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.x3, marginBottom: space.x7 },
  brandText: { fontFamily: font.semibold, fontSize: 18, letterSpacing: 1.2, color: color.ink },
  title: { fontFamily: font.light, fontSize: 32, lineHeight: 40, color: color.ink },
  subtitle: { ...text.body, color: color.ink2 },
  foot: { textAlign: 'center' },
});

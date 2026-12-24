import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api, ApiError } from '../api';
import { useBank, type Profile } from '../bank';
import { errorMessage } from '../labels';
import { color, font, space, text } from '../theme';
import { Icon, Link, Mark } from '../ui';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';
import { AddressScreen } from './AddressScreen';

const rows = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', 'erase']];

/** Sign-in for the customer this phone remembers: the PIN is enough, and it is sent by itself after the last digit. */
export function PinScreen({ profile }: { profile: Profile }) {
  const { signIn, forget, expired } = useBank();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [addressing, setAddressing] = useState(false);
  const typed = useRef(''); // quick taps arrive before `pin` is drawn

  const show = (next: string) => { typed.current = next; setPin(next); };

  async function press(key: string) {
    if (busy || typed.current.length >= profile.pinLength) return;
    setError(null);
    show(key === 'erase' ? typed.current.slice(0, -1) : typed.current + key);
    if (typed.current.length < profile.pinLength) return;
    setBusy(true);
    try {
      signIn(await api.login(profile.phone, typed.current), profile.pinLength);
    } catch (caught) {
      setError(caught);
      show('');
      setBusy(false);
    }
  }

  const message = error instanceof ApiError && error.code === 'invalid_credentials' ? 'Неверный PIN. Попробуйте ещё раз.'
    : error !== null ? errorMessage(error)
      : expired ? 'Сессия закончилась. Введите PIN, чтобы продолжить.' : 'Введите PIN';

  if (addressing) return <AddressScreen onClose={() => { setAddressing(false); setError(null); }} />;
  return (
    <Screen>
      <View style={s.head}>
        <Mark size={64} />
        <Text accessibilityRole="header" style={s.title}>С возвращением</Text>
        <Text numberOfLines={1} style={[text.body, { color: color.ink2 }]}>{profile.name}</Text>
      </View>

      <View style={s.middle}>
        <View accessible accessibilityLabel={`Введено цифр: ${pin.length} из ${profile.pinLength}`} style={s.dots}>
          {busy ? <ActivityIndicator color={color.ink} />
            : Array.from({ length: profile.pinLength }, (_, i) => <View key={i} style={[s.dot, i < pin.length && s.dotOn, error !== null && s.dotWrong]} />)}
        </View>
        <Text accessibilityLiveRegion="polite" style={[text.small, s.message, error !== null && { color: color.decline }]}>{message}</Text>
        {error instanceof ApiError && error.code === 'network_error' && <Link title="Изменить адрес банка" onPress={() => setAddressing(true)} />}
      </View>

      <View style={s.pad}>
        {rows.map((row) => (
          <View key={row.join()} style={s.row}>
            {row.map((key) => (key === '' ? <View key="empty" style={s.key} /> : (
              <Pressable key={key} accessibilityRole="button" accessibilityLabel={key === 'erase' ? 'Стереть' : key} disabled={busy} onPress={() => void press(key)}
                style={(state) => [s.key, key !== 'erase' && s.digit, state.pressed && s.pressed]}>
                {key === 'erase' ? <Icon name="erase" size={28} color={color.ink} /> : <Text style={s.digitText}>{key}</Text>}
              </Pressable>
            )))}
          </View>
        ))}
      </View>

      <View style={s.other}><Link title="Войти в другой аккаунт" disabled={busy} onPress={forget} /></View>
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { alignItems: 'center', gap: space.x1, marginTop: space.x4 },
  title: { fontFamily: font.light, fontSize: 28, lineHeight: 36, color: color.ink, marginTop: space.x3 },
  middle: { alignItems: 'center', gap: space.x2 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: space.x4, height: 28 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: color.ink3 },
  dotOn: { backgroundColor: '#fff', borderColor: '#fff' },
  dotWrong: { borderColor: color.decline },
  message: { textAlign: 'center', minHeight: 38 },
  pad: { alignItems: 'center', gap: space.x3, marginTop: 'auto' },
  row: { flexDirection: 'row', gap: space.x5 },
  key: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center' },
  digit: { backgroundColor: 'rgba(150,125,255,0.14)', borderWidth: 1, borderColor: color.line },
  pressed: { backgroundColor: color.violet },
  digitText: { fontFamily: font.regular, fontSize: 28, color: color.ink },
  other: { marginBottom: space.x3 },
});

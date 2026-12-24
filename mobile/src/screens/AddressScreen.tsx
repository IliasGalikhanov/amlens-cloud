import { useState } from 'react';
import { api, bankAddress, setBankAddress } from '../api';
import { parseAddress } from '../lib/address';
import { ADDRESS_KEY, store } from '../store';
import { text } from '../theme';
import { Button, Field, Notice } from '../ui';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';

/** Where the bank runs. Needed when the laptop gets another address in a new network. */
export function AddressScreen({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState(bankAddress().replace(/^http:\/\//, ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (busy) return;
    const address = parseAddress(typed);
    if (!address) { setError('Введите адрес, например 192.168.1.70'); return; }
    setBusy(true);
    setError('');
    if (await api.answers(address)) {
      setBankAddress(address);
      await store.write(ADDRESS_KEY, address).catch(() => {});
      onClose();
      return;
    }
    setError('Банк по этому адресу не отвечает. Проверьте, что он запущен, а телефон и ноутбук в одной сети Wi-Fi.');
    setBusy(false);
  }

  return (
    <Screen title="Адрес банка" onBack={onClose}>
      <Text style={text.small}>Банк работает на ноутбуке. Его адрес написан в окне, где запущен банк.</Text>
      <Field label="Адрес" placeholder="192.168.1.70" keyboardType="url" autoCapitalize="none" autoCorrect={false} editable={!busy}
        value={typed} onChangeText={setTyped} onSubmitEditing={save} />
      {error !== '' && <Notice tone="decline">{error}</Notice>}
      <Button title={busy ? 'Проверяем…' : 'Сохранить'} busy={busy} disabled={!typed.trim()} onPress={save} />
    </Screen>
  );
}

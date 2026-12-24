import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useBank } from '../bank';
import { formatAccountNumber } from '../lib/format';
import { formatMoney } from '../lib/money';
import { formatPhone } from '../lib/phone';
import { space, text } from '../theme';
import { Button, Details, Mark, Notice } from '../ui';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';

export function ProfileScreen({ bar }: { bar: ReactNode }) {
  const { customer, refresh, signOut } = useBank();
  return (
    <Screen title="Профиль" onRefresh={refresh} bar={bar}>
      {customer && (
        <>
          <View style={{ alignItems: 'center', gap: space.x3, paddingVertical: space.x4 }}>
            <Mark size={84} />
            <Text style={text.headline}>{customer.full_name}</Text>
          </View>
          <Details rows={[
            ['Телефон', formatPhone(customer.phone)],
            ['Счёт', formatAccountNumber(customer.account_number), true],
            ['Заморожено на проверке', formatMoney(customer.held)],
          ]} />
        </>
      )}
      <Notice tone="accent">Каждую операцию проверяет антифрод-система AERO. Пока идёт проверка, сумма заморожена.</Notice>
      <Button outline title="Выйти" onPress={signOut} />
    </Screen>
  );
}

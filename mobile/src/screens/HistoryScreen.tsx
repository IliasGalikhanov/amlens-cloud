import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { Payment } from '../api';
import { useBank } from '../bank';
import { formatDay } from '../lib/format';
import { color, font, space, text } from '../theme';
import { Empty, Notice, PaymentList, Segmented } from '../ui';
import { Screen } from '../ui/Screen';

type Filter = 'all' | 'in' | 'out';

export function HistoryScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (payment: Payment) => void }) {
  const { payments, offline, refresh } = useBank();
  const [filter, setFilter] = useState<Filter>('all');

  const days = useMemo(() => {
    const groups = new Map<string, Payment[]>();
    for (const p of payments ?? []) {
      if (filter !== 'all' && p.direction !== filter) continue;
      const day = formatDay(p.created_at);
      groups.set(day, [...(groups.get(day) ?? []), p]);
    }
    return [...groups];
  }, [payments, filter]);

  return (
    <Screen title="История" onBack={onBack} onRefresh={refresh}>
      <Segmented<Filter> options={[['all', 'Все'], ['in', 'Поступления'], ['out', 'Расходы']]} value={filter} onChange={setFilter} />
      {offline && <Notice tone="review">Нет связи с банком. Данные могли устареть.</Notice>}
      {payments === null && <Text style={text.small}>Загружаем…</Text>}
      {payments !== null && days.length === 0 && <Empty title="Операций нет" body="Здесь появятся переводы и покупки" />}
      {days.map(([day, items]) => (
        <View key={day} style={{ gap: space.x2 }}>
          <Text style={[text.small, { fontFamily: font.medium, color: color.ink3 }]}>{day}</Text>
          <PaymentList items={items} onOpen={onOpen} />
        </View>
      ))}
    </Screen>
  );
}

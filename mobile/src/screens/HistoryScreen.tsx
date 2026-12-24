import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Payment } from '../api';
import { useBank } from '../bank';
import { formatDay } from '../lib/format';
import { space, text } from '../theme';
import { Empty, Field, Notice, PaymentList, Tabs } from '../ui';
import { Screen } from '../ui/Screen';
import { Text } from '../ui/Text';

type Filter = 'all' | 'in' | 'out';

export function HistoryScreen({ bar, onOpen }: { bar: ReactNode; onOpen: (payment: Payment) => void }) {
  const { payments, offline, refresh } = useBank();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const days = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const groups = new Map<string, Payment[]>();
    for (const p of payments ?? []) {
      if (filter !== 'all' && p.direction !== filter) continue;
      if (wanted && !`${p.title} ${p.description ?? ''}`.toLowerCase().includes(wanted)) continue;
      const day = formatDay(p.created_at);
      groups.set(day, [...(groups.get(day) ?? []), p]);
    }
    return [...groups];
  }, [payments, filter, query]);

  return (
    <Screen title="История" onRefresh={refresh} bar={bar}>
      <Field icon="search" placeholder="Имя, магазин, комментарий" value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
      <Tabs<Filter> options={[['all', 'Все'], ['in', 'Поступления'], ['out', 'Расходы']]} value={filter} onChange={setFilter} />
      {offline && <Notice tone="review">Нет связи с банком. Данные могли устареть.</Notice>}
      {payments === null && <Text style={text.small}>Загружаем…</Text>}
      {payments !== null && days.length === 0 && (payments.length
        ? <Empty title="Ничего не нашлось" body="Попробуйте другой запрос или раздел" />
        : <Empty title="Операций нет" body="Здесь появятся переводы и покупки" />)}
      {days.map(([day, items]) => (
        <View key={day} style={{ gap: space.x2 }}>
          <Text style={text.small}>{day}</Text>
          <PaymentList items={items} onOpen={onOpen} />
        </View>
      ))}
    </Screen>
  );
}

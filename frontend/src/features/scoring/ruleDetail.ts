import { plural } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';

/**
 * scoring-service explains each fired rule in English
 * (backend/services/scoring/internal/domain/conditions.go and graph_rules.go).
 * The known sentences are retold in Russian; anything else is shown as sent.
 */

const money = (text: string) => {
  const match = /^(\d+(?:\.\d{1,2})?)\s*([A-Z]{3})?$/.exec(text.trim());
  return match ? formatMoney(match[1], match[2]) : text;
};

const hours = (text: string) => text.replace(/^(\d+)\s*h$/, '$1 ч');

type Rule = [RegExp, (...groups: string[]) => string];

const rules: Rule[] = [
  [/^amount (.+) is at least (.+)$/, (amount, min) => `сумма ${money(amount)} не меньше порога ${money(min)}`],
  [/^(\d+) earlier transactions in the last (\d+) min \(limit (\d+)\)$/,
    (count, minutes, limit) => `уже ${count} ${plural(Number(count), ['операция', 'операции', 'операций'])} за последние ${minutes} мин (порог ${limit})`],
  [/^made at (\d{2}):xx, inside (\d{2}):00-(\d{2}):00$/,
    (hour, from, to) => `проведена в ${hour}:xx, в ночном окне ${from}:00–${to}:00`],
  [/^merchant "(.*)" matches "(.*)"$/, (merchant, word) => `продавец «${merchant}» содержит «${word}»`],
  [/^money returns to the sender in (\d+) steps: (.+) \(last (.+)\)$/,
    (steps, path, window) => `деньги вернулись отправителю за ${steps} ${plural(Number(steps), ['шаг', 'шага', 'шагов'])}: ${path.replace(/ -> /g, ' → ')} (за ${hours(window)})`],
  [/^sender and receiver are in a group of (\d+) accounts with (\d+) transfers among them \(last (.+)\)$/,
    (members, transfers, window) => `отправитель и получатель в группе из ${members} ${plural(Number(members), ['счёта', 'счетов', 'счетов'])}, между ними ${transfers} ${plural(Number(transfers), ['перевод', 'перевода', 'переводов'])} (за ${hours(window)})`],
];

export function ruleDetailText(detail: string) {
  for (const [pattern, render] of rules) {
    const match = pattern.exec(detail);
    if (match) return render(...match.slice(1));
  }
  return detail;
}

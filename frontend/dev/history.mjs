// Local demo only: fills the last days with realistic traffic so charts have something to show.
//
// The backend stamps every operation with the current time, so operations are created through the
// public API (scored by the real rules) and each one is then moved into the past directly in the
// local dev database: transactions.created_at/updated_at and scoring.evaluations.occurred_at.
// Never point this at anything but the local Docker PostgreSQL started by `npm run backend`.
//
//   npm run history                 400 operations over 7 days
//   npm run history -- 800 14       800 operations over 14 days

import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { admin, urls } from './config.mjs';
import { api } from './lib.mjs';

const count = Number(process.argv[2] ?? 400);
const days = Number(process.argv[3] ?? 7);

function sql(statement) {
  const result = spawnSync('docker', ['exec', '-i', 'af-pg', 'psql', '-U', 'postgres', '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: statement, encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
}

/** Busy afternoons, quiet nights: a time in the last `days` days with a daily rhythm. */
const hourWeights = [1, 1, 1, 1, 1, 2, 3, 5, 8, 10, 11, 12, 12, 11, 11, 12, 13, 13, 12, 10, 8, 6, 4, 2];
const totalWeight = hourWeights.reduce((a, b) => a + b, 0);
function pastTime() {
  let r = Math.random() * totalWeight;
  let hour = 0;
  while (r > hourWeights[hour]) { r -= hourWeights[hour]; hour += 1; }
  const day = Math.floor(Math.random() * days);
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - day);
  // Bank day is Asia/Almaty (UTC+5): pick the local hour, store UTC.
  date.setUTCHours((hour - 5 + 24) % 24, Math.floor(Math.random() * 60), Math.floor(Math.random() * 60), 0);
  if (date > new Date()) date.setUTCDate(date.getUTCDate() - 1);
  return date;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const money = (min, max) => `${Math.round(min + Math.random() * (max - min))}.00`;

const shops = ['Magnum Cash&Carry', 'Small', 'Kaspi Магазин', 'Technodom', 'Sulpak', 'Yandex Go', 'Wolt', 'Meloman', 'Arbuz.kz', 'Glovo', 'Air Astana', 'Chocofamily'];
const risky = ['BetBoom Casino', 'Olimp Bet', 'Pin-Up Casino', 'Crypto Exchange KZ'];

const { access_token: token } = await api(urls.accounts, 'POST', '/api/v1/auth/login', { body: admin });
const accounts = (await api(urls.accounts, 'GET', '/api/v1/accounts?status=active&limit=200', { token })).items
  .filter((account) => account.currency === 'KZT');
if (accounts.length < 3) throw new Error('Run npm run seed first: need active KZT accounts.');

// People send money to the same one or two people again and again; strangers are rare.
// Ring accounts from the seed are left out, so the loops on the graph are the planted ones.
const ringNames = /Ерлан|Асель|Тимур|Мадина|Сергей Ли|Алия|Данияр|Гульнар|Руслан/;
const ordinary = accounts.filter((a) => !ringNames.test(a.holder_name));
const usual = new Map(ordinary.map((a) => {
  const others = ordinary.filter((o) => o.id !== a.id);
  return [a.id, [pick(others), pick(others)]];
}));

const statuses = {};
const decided = [];
for (let i = 0; i < count; i += 1) {
  const account = pick(accounts);
  const roll = Math.random();
  let body;
  if (roll < 0.62) body = { kind: 'purchase', amount: money(800, 60000), merchant_name: pick(shops) };
  else if (roll < 0.72) body = { kind: 'purchase', amount: money(5000, 90000), merchant_name: pick(risky) };
  else if (roll < 0.8) body = { kind: 'purchase', amount: money(500000, 1500000), merchant_name: pick(shops) };
  else if (roll < 0.92 && usual.has(account.id)) {
    const other = Math.random() < 0.9 ? pick(usual.get(account.id)) : pick(ordinary.filter((a) => a.id !== account.id));
    body = { kind: 'transfer', amount: money(2000, 150000), counterparty_account_id: other.id };
  } else body = { kind: 'withdrawal', amount: money(5000, 200000) };
  body ??= { kind: 'purchase', amount: money(800, 60000), merchant_name: pick(shops) };

  const transaction = await api(urls.transactions, 'POST', '/api/v1/transactions', {
    token, headers: { 'Idempotency-Key': randomUUID() },
    body: { account_id: account.id, currency: 'KZT', ...body },
  });
  statuses[transaction.status] = (statuses[transaction.status] ?? 0) + 1;

  const at = pastTime().toISOString();
  sql(`UPDATE transactions.transactions SET created_at = '${at}', updated_at = '${at}' WHERE id = '${transaction.id}';
       UPDATE scoring.evaluations SET occurred_at = '${at}', created_at = '${at}' WHERE transaction_id = '${transaction.id}';`);

  // Analysts already worked through most of the older review cases.
  if (transaction.status === 'review' && Math.random() < 0.7) decided.push({ id: transaction.id, at });
  if ((i + 1) % 50 === 0) console.log(`${i + 1}/${count}`);
}

for (const { id, at } of decided) {
  const approve = Math.random() < 0.55;
  if (approve) await api(urls.transactions, 'POST', `/api/v1/transactions/${id}/approve`, { token });
  else await api(urls.transactions, 'POST', `/api/v1/transactions/${id}/decline`, { token, body: { reason: pick(['Клиент не подтвердил операцию', 'Признаки дроппера', 'Подозрение на мошенничество']) } });
  const waited = 5 + Math.floor(Math.random() * 240);
  const decidedAt = new Date(Math.min(Date.parse(at) + waited * 60_000, Date.now())).toISOString();
  sql(`UPDATE transactions.transactions SET updated_at = '${decidedAt}' WHERE id = '${id}';`);
}

console.log('Created by status:', statuses, `analyst decisions: ${decided.length}`);

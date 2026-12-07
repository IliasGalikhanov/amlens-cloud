// Fills a fresh local backend with demo data through the public API:
// an analyst user, accounts, ordinary purchases and the cases each rule catches.
//
//   npm run seed            only if there are no accounts yet
//   npm run seed -- --force add another batch anyway
//   npm run seed -- --review add a few operations for the review queue to existing accounts

import { randomUUID } from 'node:crypto';
import { admin, analyst, urls } from './config.mjs';
import { api, withControlDigit } from './lib.mjs';

const force = process.argv.includes('--force');
const reviewOnly = process.argv.includes('--review');

const { access_token: token } = await api(urls.accounts, 'POST', '/api/v1/auth/login', { body: admin });

if (reviewOnly) {
  const { items } = await api(urls.accounts, 'GET', '/api/v1/accounts?status=active&limit=50', { token });
  const kzt = items.filter((account) => account.currency === 'KZT');
  const merchants = ['Pin-Up Casino', 'Olimp Bet', 'Vulkan Casino', 'Parimatch'];
  const statuses = {};
  for (let i = 0; i < Math.min(6, kzt.length); i += 1) {
    const big = i % 2 === 0;
    const transaction = await api(urls.transactions, 'POST', '/api/v1/transactions', {
      token,
      headers: { 'Idempotency-Key': randomUUID() },
      body: big
        ? { account_id: kzt[i].id, kind: 'purchase', amount: `${520000 + i * 13000}.00`, currency: 'KZT', merchant_name: 'Alser' }
        : { account_id: kzt[i].id, kind: 'purchase', amount: `${12000 + i * 1500}.00`, currency: 'KZT', merchant_name: merchants[i % merchants.length] },
    });
    statuses[transaction.status] = (statuses[transaction.status] ?? 0) + 1;
  }
  console.log('Added operations by status:', statuses);
  process.exit(0);
}
const existing = await api(urls.accounts, 'GET', '/api/v1/accounts?limit=1', { token });
if (existing.items.length && !force) {
  console.log('Accounts already exist; run with --force to add another batch.');
  process.exit(0);
}

try {
  await api(urls.accounts, 'POST', '/api/v1/users', { token, body: { ...analyst, role: 'analyst' } });
  console.log(`analyst: ${analyst.email} / ${analyst.password}`);
} catch (error) {
  if (error.code !== 'email_taken') throw error;
}

let stem = 90010130000 + Math.floor(Math.random() * 5000) * 10;
async function open(holderName, currency = 'KZT', dailyLimit = '5000000') {
  stem += 7;
  const account = await api(urls.accounts, 'POST', '/api/v1/accounts', {
    token, body: { holder_name: holderName, holder_iin: withControlDigit(stem), currency, daily_limit: dailyLimit },
  });
  return account;
}

const results = { approved: 0, review: 0, declined: 0, pending: 0 };
async function pay(account, kind, amount, extra = {}) {
  const transaction = await api(urls.transactions, 'POST', '/api/v1/transactions', {
    token,
    headers: { 'Idempotency-Key': randomUUID() },
    body: { account_id: account.id, kind, amount, currency: account.currency, ...extra },
  });
  results[transaction.status] += 1;
  return transaction;
}
const buy = (account, amount, merchant) => pay(account, 'purchase', amount, { merchant_name: merchant });
const send = (from, to, amount) => pay(from, 'transfer', amount, { counterparty_account_id: to.id });

// Ordinary clients
const aigerim = await open('Айгерим Садыкова');
await buy(aigerim, '12450.00', 'Magnum Cash&Carry');
await buy(aigerim, '3200.00', 'Kaspi Магазин');
await buy(aigerim, '45000.00', 'BetBoom Casino');                  // high-risk merchant → review

const nurlan = await open('Нурлан Беков');
await buy(nurlan, '8900.00', 'Small');
await buy(nurlan, '650000.00', 'Technodom');                     // large amount → review
await pay(nurlan, 'withdrawal', '20000.00');

const dana = await open('Дана Омарова');
await buy(dana, '780000.00', 'Royal Casino Almaty');             // large + casino → declined

const bauyrzhan = await open('Бауыржан Ахметов', 'KZT', '100000');
await buy(bauyrzhan, '60000.00', 'Sulpak');
await buy(bauyrzhan, '55000.00', 'Sulpak');                      // over the daily limit → declined

const zhanna = await open('Жанна Ким');
for (let i = 0; i < 6; i += 1) await buy(zhanna, `${1500 + i * 100}.00`, 'Yandex Go'); // burst → review

const usd = await open('Michael Brown', 'USD', '10000');
await buy(usd, '120.00', 'Apple Store');

// Money goes round and returns to the sender: A → B → C → D → A
const loop = [await open('Ерлан Жумабаев'), await open('Асель Нурланова'), await open('Тимур Исаев'), await open('Мадина Сейткали')];
for (let i = 0; i < loop.length; i += 1) await send(loop[i], loop[(i + 1) % loop.length], `${300000 - i * 5000}.00`);

// A tight group of accounts that keep paying each other
const ring = [];
for (const name of ['Сергей Ли', 'Алия Каримова', 'Данияр Оспанов', 'Гульнар Абенова', 'Руслан Тен']) ring.push(await open(name));
const ringTransfers = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [0, 2], [1, 3], [2, 4], [3, 0], [4, 1]];
for (const [from, to] of ringTransfers) await send(ring[from], ring[to], `${95000 + from * 1000 + to * 100}.00`);

// Ordinary transfers outside any ring
await send(aigerim, nurlan, '15000.00');
await send(nurlan, dana, '7000.00');

// A blocked account: its new operations are declined
const blocked = await open('Олжас Мухамедов');
await api(urls.accounts, 'POST', `/api/v1/accounts/${blocked.id}/block`, { token, body: { reason: 'Подозрение на дроппера: обращение банка-получателя' } });
await buy(blocked, '5000.00', 'Small');

console.log('Seeded transactions by status:', results);

// Plays the receipt-ocr Cloud Function locally: reports what it "read" from the
// receipt of a purchase, so the verdict shows up in the interface.
//
//   node dev/receipt-result.mjs <transaction_id> [verified|mismatch|unreadable]

import { admin, urls } from './config.mjs';
import { api, serviceToken, withControlDigit } from './lib.mjs';

const [transactionId, outcome = 'verified'] = process.argv.slice(2);
if (!transactionId || !['verified', 'mismatch', 'unreadable'].includes(outcome)) {
  console.error('usage: node dev/receipt-result.mjs <transaction_id> [verified|mismatch|unreadable]');
  process.exit(2);
}

const { access_token: token } = await api(urls.accounts, 'POST', '/api/v1/auth/login', { body: admin });
const transaction = await api(urls.transactions, 'GET', `/api/v1/transactions/${transactionId}`, { token });
const receipt = await api(urls.transactions, 'GET', `/api/v1/transactions/${transactionId}/receipt`, { token });

const body = outcome === 'unreadable'
  ? { object_key: receipt.object_key, readable: false }
  : {
    object_key: receipt.object_key,
    readable: true,
    total: outcome === 'mismatch' ? '1.00' : transaction.amount.amount,
    currency: transaction.amount.currency,
    issued_at: transaction.created_at,
    fiscal_sign: '1234567890',
    seller_bin: withControlDigit('99014000123'),
    merchant_name: transaction.merchant_name ?? 'ТОО «Магазин»',
  };

const result = await api(urls.transactions, 'PUT', `/api/v1/receipts/${receipt.id}/result`, { token: serviceToken(), body });
console.log(`receipt ${result.id}: ${result.status}`, result.mismatches ?? '');

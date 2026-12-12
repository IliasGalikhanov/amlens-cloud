// Failover demo: a steady flow of transactions while a pod is deleted
// (kubectl delete pod ...). Passing thresholds = no user-visible errors.
//
//   k6 run -e BASE_URL=https://api.<domain> \
//          -e ADMIN_EMAIL=admin@bank.kz -e ADMIN_PASSWORD=... \
//          deploy/load/failover-test.js
import { login, openAccounts, purchase } from './lib.js';

export const options = {
  scenarios: {
    steady: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.RATE || 20),      // requests per second
      timeUnit: '1s',
      duration: __ENV.DURATION || '3m',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  const token = login();
  return { token, accounts: openAccounts(token, 10) };
}

export default function (data) {
  purchase(data.token, data.accounts[Math.floor(Math.random() * data.accounts.length)]);
}

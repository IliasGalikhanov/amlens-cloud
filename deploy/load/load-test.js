// HPA demo: ramps up POST /api/v1/transactions until CPU of the pods
// passes 60 % and the HPA adds replicas (2 -> 5), then ramps down.
//
//   k6 run -e BASE_URL=https://api.<domain> \
//          -e ADMIN_EMAIL=admin@bank.kz -e ADMIN_PASSWORD=... \
//          deploy/load/load-test.js
//
// Watch at the same time:  kubectl -n antifraud get hpa -w
import { sleep } from 'k6';
import { login, openAccounts, purchase } from './lib.js';

const peak = Number(__ENV.PEAK_VUS || 60);

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: Math.round(peak / 3) },  // warm-up
        { duration: '2m', target: peak },                  // HPA should react here
        { duration: '4m', target: peak },                  // hold: pods 2 -> 5
        { duration: '1m', target: 0 },                     // ramp down
      ],
      gracefulRampDown: '20s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],                                     // < 1 % errors
    'http_req_duration{name:create_transaction}': ['p(95)<1000'],       // p95 < 1 s
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(90)', 'p(95)', 'max'],
};

export function setup() {
  const token = login();
  const accounts = openAccounts(token, Number(__ENV.ACCOUNTS || 20));
  return { token, accounts };
}

export default function (data) {
  const acc = data.accounts[Math.floor(Math.random() * data.accounts.length)];
  purchase(data.token, acc);
  sleep(Number(__ENV.THINK_TIME || 0.1));
}

// Local development settings shared by the dev scripts. Not used in the cloud.

export const ports = { accounts: 18081, transactions: 18091, scoring: 18085, postgres: 55432, minio: 9000 };

export const jwtSecret = process.env.JWT_SECRET ?? 'local-dev-secret-at-least-32-bytes-long';
export const admin = { email: 'admin@bank.kz', password: 'change-me-please' };
export const analyst = { email: 'analyst@bank.kz', password: 'analyst-pass-2026' };

export const urls = {
  accounts: `http://127.0.0.1:${ports.accounts}`,
  transactions: `http://127.0.0.1:${ports.transactions}`,
  scoring: `http://127.0.0.1:${ports.scoring}`,
};

// Starts the backend for local frontend work: PostgreSQL and MinIO in Docker,
// the three Go services built from ../backend. Ctrl+C stops the services;
// the containers keep running (docker rm -f af-pg af-minio to remove them).
//
//   npm run backend

import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { admin, jwtSecret, ports, urls } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(here, '../../backend');
const binDir = join(here, '.bin');
const logDir = join(here, '.logs');
const exe = process.platform === 'win32' ? '.exe' : '';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  return { ok: result.status === 0, out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
}

function ensureContainer(name, runArgs) {
  const state = run('docker', ['inspect', '-f', '{{.State.Running}}', name]);
  if (state.ok && state.out === 'true') return console.log(`[dev] ${name} is running`);
  const result = state.ok ? run('docker', ['start', name]) : run('docker', ['run', '-d', '--name', name, ...runArgs]);
  if (!result.ok) throw new Error(`[dev] cannot start ${name}: ${result.err}`);
  console.log(`[dev] ${name} started`);
}

async function waitFor(label, check, attempts = 60) {
  for (let i = 0; i < attempts; i += 1) {
    if (await check()) return;
    await sleep(500);
  }
  throw new Error(`[dev] ${label} did not become ready`);
}

if (!run('docker', ['info', '--format', '{{.ServerVersion}}']).ok) {
  console.error('[dev] Docker is not running. Start Docker Desktop and run npm run backend again.');
  process.exit(1);
}

ensureContainer('af-pg', ['-p', `${ports.postgres}:5432`, '-e', 'POSTGRES_PASSWORD=dev', 'postgres:17']);
ensureContainer('af-minio', [
  '-p', `${ports.minio}:9000`, '-p', '9001:9001',
  '-e', 'MINIO_ROOT_USER=minioadmin', '-e', 'MINIO_ROOT_PASSWORD=minioadmin',
  'quay.io/minio/minio', 'server', '/data', '--console-address', ':9001',
]);
await waitFor('PostgreSQL', () => run('docker', ['exec', 'af-pg', 'pg_isready', '-U', 'postgres']).ok);
await waitFor('MinIO', () =>
  run('docker', ['exec', 'af-minio', 'mc', 'alias', 'set', 'local', 'http://127.0.0.1:9000', 'minioadmin', 'minioadmin']).ok);
run('docker', ['exec', 'af-minio', 'mc', 'mb', '--ignore-existing', 'local/raw-uploads']);
console.log('[dev] bucket raw-uploads is ready');

const common = {
  DATABASE_URL: `postgres://postgres:dev@localhost:${ports.postgres}/postgres?sslmode=disable`,
  JWT_SECRET: jwtSecret,
  BCRYPT_COST: '10',
  LOG_LEVEL: 'info',
};
const services = {
  accounts: {
    HTTP_ADDR: `:${ports.accounts}`,
    BOOTSTRAP_ADMIN_EMAIL: admin.email,
    BOOTSTRAP_ADMIN_PASSWORD: admin.password,
  },
  scoring: { HTTP_ADDR: `:${ports.scoring}` },
  transactions: {
    HTTP_ADDR: `:${ports.transactions}`,
    ACCOUNTS_URL: urls.accounts,
    SCORING_URL: urls.scoring,
    S3_ENDPOINT: `localhost:${ports.minio}`,
    S3_REGION: 'us-east-1',
    S3_USE_SSL: 'false',
    S3_ACCESS_KEY_ID: 'minioadmin',
    S3_SECRET_ACCESS_KEY: 'minioadmin',
    RECEIPTS_BUCKET: 'raw-uploads',
  },
};

mkdirSync(binDir, { recursive: true });
mkdirSync(logDir, { recursive: true });
for (const name of Object.keys(services)) {
  console.log(`[dev] building ${name}-service`);
  const build = run('go', ['build', '-o', join(binDir, name + exe), `./services/${name}/cmd/${name}`], { cwd: backendDir });
  if (!build.ok) throw new Error(build.err);
}

// Logs are JSON lines; show the useful part and keep the full line in .logs/.
function show(name, line) {
  try {
    const entry = JSON.parse(line);
    const request = entry.path ? ` ${entry.method} ${entry.path} ${entry.status}` : '';
    console.log(`[${name}] ${entry.level} ${entry.msg}${request}${entry.error ? ` ${entry.error}` : ''}`);
  } catch {
    console.log(`[${name}] ${line}`);
  }
}

const children = Object.entries(services).map(([name, env]) => {
  const log = createWriteStream(join(logDir, `${name}.log`), { flags: 'a' });
  const child = spawn(join(binDir, name + exe), [], { env: { ...process.env, ...common, ...env } });
  let buffer = '';
  const onData = (chunk) => {
    log.write(chunk);
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) show(name, line);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code) => console.log(`[${name}] exited with ${code}`));
  return child;
});

for (const [name, url] of Object.entries(urls)) {
  await waitFor(`${name}-service`, async () => {
    try { return (await fetch(`${url}/readyz`)).ok; } catch { return false; }
  });
  console.log(`[dev] ${name}-service ready at ${url}`);
}
console.log(`[dev] sign in as ${admin.email} / ${admin.password}; fill demo data with: npm run seed`);

const stop = () => { for (const child of children) child.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// Packs the mini-bank with its own copy of the anti-fraud system for one
// small server: dist/aero-bank-server.tar.gz. Nothing is built on the server.
//
//   node scripts/bank-server.mjs

import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist/aero-bank');

function run(command, args, cwd = root) {
  if (spawnSync(command, args, { cwd, stdio: 'inherit' }).status !== 0) {
    console.error(`[bank-server] failed: ${command} ${args.join(' ')}`);
    process.exit(1);
  }
}

const platform = ['--platform', 'linux/amd64'];
const services = ['accounts', 'transactions', 'scoring', 'bank'];
for (const name of services) {
  run('docker', ['build', '-q', ...platform, '-f', 'deploy/docker/Dockerfile', '--build-arg', `SERVICE=${name}`, '-t', `aero-bank/${name}`, '.']);
}
run('docker', ['build', '-q', ...platform, '-f', 'frontend/Dockerfile', '-t', 'aero-bank/console', '.']);
run('docker', ['pull', '-q', ...platform, 'postgres:17-alpine']);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of ['compose.yaml', 'Caddyfile', 'start.sh', 'README.md']) {
  cpSync(join(root, 'backend/services/bank/server', file), join(out, file));
}
run('docker', ['save', ...platform, '-o', join(out, 'images.tar'), ...services.map((name) => `aero-bank/${name}`), 'aero-bank/console', 'postgres:17-alpine']);
// In a container, so that start.sh stays executable when packed on Windows.
run('docker', ['run', '--rm', '-v', `${join(root, 'dist')}:/dist`, '-w', '/dist', 'postgres:17-alpine', 'sh', '-c',
  'set -eo pipefail; gzip -f aero-bank/images.tar; chmod 755 aero-bank/start.sh; tar -cf - aero-bank | gzip -1 > aero-bank-server.tar.gz']);
console.log(`[bank-server] ready: ${out}-server.tar.gz (${Math.round(statSync(`${out}-server.tar.gz`).size / 1e6)} MB)`);

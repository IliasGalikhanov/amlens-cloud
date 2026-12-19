// Short Terraform summary for the admin monitoring screen.
//
//   node scripts/terraform-status.mjs --env dev --plan > status.json
//   node scripts/terraform-status.mjs --env dev --out deploy/docker/status/terraform.json
//
// Counts resources per module and, with --plan, says whether the cloud still
// matches the code. Only module names and counts are written: the state and the
// plan hold secrets and are never saved or printed. Needs an initialised
// environment and access to the state backend.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Resources per top-level module from the output of `terraform state list`. */
export function countModules(list) {
  const counts = new Map();
  for (const line of list.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    // Data sources are read, not managed: "data.x.y" or "module.a.data.x.y".
    if (/(^|\.)data\./.test(line.replace(/\["[^"]*"\]/g, ''))) continue;
    const name = /^module\.([A-Za-z0-9_-]+)/.exec(line)?.[1] ?? 'root';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const modules = [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { total: modules.reduce((sum, m) => sum + m.count, 0), modules };
}

/** `terraform plan -detailed-exitcode`: 0 no changes, 2 changes, anything else failed. */
export function driftFrom(exitCode) {
  return exitCode === 0 ? 'none' : exitCode === 2 ? 'changes' : 'unknown';
}

function run(command, args) {
  const r = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.error) throw new Error(`${command}: ${r.error.message}`);
  return r;
}

function main(argv) {
  const value = (flag) => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1]; };
  const environment = value('--env');
  if (!environment || !/^[a-z0-9-]+$/.test(environment)) {
    console.error('Укажите окружение: --env dev');
    process.exit(2);
  }
  const chdir = `-chdir=terraform/environments/${environment}`;
  const list = run('terraform', [chdir, 'state', 'list']);
  if (list.status !== 0) {
    console.error('terraform state list не выполнился:\n' + list.stderr);
    process.exit(1);
  }
  let drift = 'unknown';
  if (argv.includes('--plan')) {
    const plan = run('terraform', [chdir, 'plan', '-detailed-exitcode', '-input=false', '-lock=false', '-no-color']);
    drift = driftFrom(plan.status);
    if (drift === 'unknown') console.error('terraform plan не выполнился, расхождение с кодом неизвестно:\n' + plan.stderr);
  }
  const version = run('terraform', ['version', '-json']);
  const revision = run('git', ['rev-parse', '--short', 'HEAD']);
  const status = {
    environment,
    checked_at: new Date().toISOString(),
    revision: revision.status === 0 ? revision.stdout.trim() : undefined,
    terraform_version: version.status === 0 ? JSON.parse(version.stdout).terraform_version : undefined,
    drift,
    ...countModules(list.stdout),
  };
  const text = JSON.stringify(status, null, 2) + '\n';
  const out = value('--out');
  if (!out) { process.stdout.write(text); return; }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, text);
  console.error(`Записано: ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));

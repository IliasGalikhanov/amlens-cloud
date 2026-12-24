// Builds the mini-bank as an Android file that can be sent to other people:
// mobile/dist/aero-bank.apk. Needs a JDK and the Android SDK.
//
//   node scripts/apk.mjs                 the bank is this computer
//   node scripts/apk.mjs 192.168.1.70    another address, also http(s)://...
//
// The address can be changed later in the app.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAddress } from '../mobile/src/lib/address.ts';
import { lanAddress } from './lan.mjs';

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '../mobile');
const windows = process.platform === 'win32';

function fail(message) {
  console.error(`[apk] ${message}`);
  process.exit(1);
}

const address = parseAddress(process.argv[2] ?? (await lanAddress()) ?? '');
if (!address) fail('this computer is not in a network, pass the address of the bank');
const sdk = process.env.ANDROID_HOME ?? (windows ? join(process.env.LOCALAPPDATA, 'Android/Sdk')
  : join(homedir(), process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk'));
if (!existsSync(sdk)) fail('Android SDK not found, install it or set ANDROID_HOME');

const env = { ...process.env, ANDROID_HOME: sdk, NODE_ENV: 'production', EXPO_NO_TELEMETRY: '1', CI: '1', EXPO_PUBLIC_BANK_URL: address };
function run(command, cwd) {
  if (spawnSync(command, { cwd, env, stdio: 'inherit', shell: true }).status !== 0) fail(`failed: ${command}`);
}

console.log(`[apk] the app will look for the bank at ${address}`);
run('npx expo prebuild --platform android --no-install', mobile);
// Phones only: without the emulator's processors the file is half the size.
const cpus = process.env.APK_CPUS ?? 'armeabi-v7a,arm64-v8a';
const gradle = windows ? `.\\gradlew.bat -I "${join(mobile, '../scripts/apk.init.gradle')}"` : './gradlew';
run(`${gradle} "-Dorg.gradle.jvmargs=-Xmx2g -XX:MaxMetaspaceSize=1g" :app:assembleRelease -PreactNativeArchitectures=${cpus}`, join(mobile, 'android'));

const apk = join(mobile, 'dist/aero-bank.apk');
mkdirSync(dirname(apk), { recursive: true });
copyFileSync(join(mobile, 'android/app/build/outputs/apk/release/app-release.apk'), apk);
console.log(`[apk] ready: ${apk} (${Math.round(statSync(apk).size / 1e6)} MB)`);

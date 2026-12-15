import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

let root;
let script;

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'spackl-eas-config-'));
  mkdirSync(path.join(root, 'scripts'));
  mkdirSync(path.join(root, 'android', 'app'), { recursive: true });
  script = path.join(root, 'scripts', 'prepare-eas-firebase.cjs');
  copyFileSync(path.resolve('scripts/prepare-eas-firebase.cjs'), script);
});

after(() => rmSync(root, { recursive: true, force: true }));

test('copies the supplied Android file to the native project', () => {
  const source = path.join(root, 'firebase.json');
  const destination = path.join(root, 'android', 'app', 'google-services.json');
  writeFileSync(source, '{"test":true}');
  execFileSync(process.execPath, [script], {
    env: { ...process.env, EAS_BUILD_PLATFORM: 'android', GOOGLE_SERVICES_JSON: source },
  });
  assert.equal(readFileSync(destination, 'utf8'), '{"test":true}');
});

test('fails explicitly when the Android file variable is missing', () => {
  const env = { ...process.env, EAS_BUILD_PLATFORM: 'android' };
  delete env.GOOGLE_SERVICES_JSON;
  const result = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Set the GOOGLE_SERVICES_JSON EAS file variable/);
});

test('does not require Android configuration for iOS', () => {
  const env = { ...process.env, EAS_BUILD_PLATFORM: 'ios' };
  delete env.GOOGLE_SERVICES_JSON;
  execFileSync(process.execPath, [script], { env });
});

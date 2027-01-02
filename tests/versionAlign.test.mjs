import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf-8');

test('版本号统一对齐 7.5.1（package/lock/version.json）', () => {
  const pkg = JSON.parse(read('../package.json'));
  const lock = JSON.parse(read('../package-lock.json'));
  const versionJson = JSON.parse(read('../version.json'));

  assert.equal(pkg.version, '7.5.1');
  assert.equal(lock.version, '7.5.1');
  assert.equal(lock.packages[''].version, '7.5.1');
  assert.equal(versionJson.version, '7.5.1');
  assert.match(versionJson.notes, /7\.5\.1/);
  assert.doesNotMatch(versionJson.notes, /\*\*/);
});

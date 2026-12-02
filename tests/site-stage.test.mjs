import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStage, isPreviewRuntime, STAGES } from '../src/lib/site-stage.js';

test('parseStage: lipsa, gol sau production => production', () => {
  assert.equal(parseStage(undefined), 'production');
  assert.equal(parseStage(''), 'production');
  assert.equal(parseStage('production'), 'production');
});

test('parseStage: preview => preview', () => {
  assert.equal(parseStage('preview'), 'preview');
});

test('parseStage: orice altceva arunca (fail-closed), fara a afisa valoarea', () => {
  for (const bad of ['weird', 'Preview', 'PRODUCTION', ' preview', 'preview ', 'staging', '0', 'null', ' ']) {
    assert.throws(() => parseStage(bad), /PUBLIC_SITE_STAGE/, JSON.stringify(bad));
  }
  try {
    parseStage('secret-looking-value');
  } catch (error) {
    assert.ok(!error.message.includes('secret-looking-value'));
    for (const stage of STAGES) assert.ok(error.message.includes(stage));
  }
});

test('isPreviewRuntime: true doar pentru "preview" exact', () => {
  assert.equal(isPreviewRuntime({ PUBLIC_SITE_STAGE: 'preview' }), true);
});

test('isPreviewRuntime: orice altceva e false si nu arunca', () => {
  for (const env of [
    undefined,
    null,
    {},
    { PUBLIC_SITE_STAGE: '' },
    { PUBLIC_SITE_STAGE: 'production' },
    { PUBLIC_SITE_STAGE: 'Preview' },
    { PUBLIC_SITE_STAGE: ' preview' },
    { PUBLIC_SITE_STAGE: 'weird' },
    { PUBLIC_SITE_STAGE: true },
    { PUBLIC_SITE_STAGE: ['preview'] },
  ]) {
    assert.equal(isPreviewRuntime(env), false, JSON.stringify(env));
  }
});

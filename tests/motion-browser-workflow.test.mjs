import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Contract pe workflow-ul neobligatoriu al testului de browser al mișcării (.github/workflows/motion-browser.yml):
// acțiuni fixate pe SHA, permisiuni minime, fără credențiale persistate, fără date din PR în `run:`, neobligatoriu real.
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const WF = read('.github/workflows/motion-browser.yml');

test('motion-browser.yml: declanșat pe pull_request și push pe main, nu pull_request_target', () => {
  assert.match(WF, /^on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]/m);
  assert.doesNotMatch(WF.replace(/^\s*#.*$/gm, ''), /pull_request_target/);
});

test('motion-browser.yml: permissions contents: read, la nivel de workflow', () => {
  assert.match(WF, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(WF, /:\s*write\b/);
});

test('motion-browser.yml: toate acțiunile sunt fixate pe SHA de 40 hex, cu comentariu de versiune', () => {
  const uses = [...WF.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)];
  assert.ok(uses.length >= 3, 'prea puține acțiuni găsite');
  for (const [, ref, rest] of uses) {
    assert.match(ref, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `acțiune nefixată pe SHA: ${ref}`);
    assert.match(rest, /#\s*v\d/, `lipsește comentariul de versiune la ${ref}`);
  }
});

test('motion-browser.yml: checkout cu persist-credentials: false', () => {
  assert.match(WF, /actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+persist-credentials: false/);
});

test('motion-browser.yml: niciun ${{ github.event.* }} / head_ref / secrets în `run:`; expresiile sunt doar în concurrency', () => {
  const runLines = WF.split('\n').filter((l) => /^\s*-?\s*run:/.test(l));
  assert.ok(runLines.length >= 3);
  for (const l of runLines) assert.doesNotMatch(l, /\$\{\{/, `expresie în run: ${l}`);
  assert.doesNotMatch(WF, /github\.event\.|head_ref|secrets\./);
  assert.match(WF, /concurrency:\n {2}group: motion-browser-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: true/);
});

test('motion-browser.yml: pașii cer build-ul cu cheia publică de test și testul cu setul restrâns; neobligatoriu real (fără continue-on-error)', () => {
  assert.match(WF, /run: pnpm install --frozen-lockfile/);
  assert.match(WF, /run: pnpm build\n\s+env:\n(?:\s+#[^\n]*\n)*\s+PUBLIC_TURNSTILE_SITE_KEY: 1x00000000000000000000AA/);
  assert.match(WF, /run: node --test tests\/motion-browser\.mjs/);
  for (const v of ['AI17_DIST: dist', 'CHROME_PATH: /usr/bin/google-chrome', 'AI17_MOTION_SCOPE: ci']) assert.ok(WF.includes(v), v);
  assert.match(WF, /timeout-minutes: 20/);
  assert.doesNotMatch(WF, /continue-on-error/);
  assert.doesNotMatch(WF, /AI17_DRAFT_PAGES/);
});

test('tests/motion-browser.mjs: AI17_MOTION_SCOPE=ci restrânge setul, fără să schimbe implicitul', () => {
  const src = read('tests/motion-browser.mjs');
  assert.match(src, /const CI_SCOPE = process\.env\.AI17_MOTION_SCOPE === 'ci';/);
  assert.match(src, /CI_SCOPE \? \['\/evenimente\/', '\/en\/events\/', '\/'\] : \['\/evenimente\/', '\/en\/events\/', '\/legal\/cookies\/', '\/en\/legal\/cookies\/', '\/', \.\.\.DRAFT_PAGES\]/);
  assert.match(src, /VIEWPORTS = CI_SCOPE \? \[\[1440, 900\]\] : \[\s*\[390, 844\],\s*\[1440, 900\],\s*\]/);
  assert.match(src, /AI17_CHROME_NO_SANDBOX === '1'/);
});

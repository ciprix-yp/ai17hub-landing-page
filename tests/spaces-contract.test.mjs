import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SPACES = readFileSync(new URL('../src/components/Spaces.astro', import.meta.url), 'utf8');

test('spatii: indicatorul de tab se randeaza pe TOATE tab-urile, cu opacity initial 1 doar pe primul', () => {
  const tabs = SPACES.slice(SPACES.indexOf('floors.map((floor, i) => ('), SPACES.indexOf('<!-- Tab panels -->'));
  assert.match(tabs, /class="spaces-tab-indicator /);
  // nu mai e conditionat de primul tab (bug: aparea doar pe i === 0)
  assert.doesNotMatch(tabs, /i === 0 && \(\s*<span/);
  assert.match(tabs, /opacity: \$\{i === 0 \? 1 : 0\}/);
});

test('spatii: JS-ul de tab-uri controleaza opacity pe indicatorul fiecarui tab (activ 1, restul 0)', () => {
  assert.match(SPACES, /indicator\.style\.opacity = '0'/);
  assert.match(SPACES, /activeIndicator\.style\.opacity = '1'/);
});

test('spatii: pe telefon imaginea etajului e deasupra textului; tab-urile au px-4 si nu depasesc la 320 px', () => {
  assert.match(SPACES, /class="floor-slideshow relative overflow-hidden order-first md:order-none"/);
  assert.match(SPACES, /gap-6 md:gap-8 pt-6 md:pt-0/);
  assert.match(SPACES, /pt-0 pb-2 md:py-12/);
  assert.match(SPACES, /text-sm sm:text-base px-4 sm:px-6/);
});

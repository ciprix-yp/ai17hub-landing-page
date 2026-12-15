import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');
const LINE = read('InfiniteLine.astro');

test('InfiniteLine: cu prefers-reduced-motion linia e desenata din start, fara tranzitie', () => {
  const m = LINE.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n  \}\n/);
  assert.ok(m, 'blocul reduced-motion lipseste');
  assert.match(m[1], /stroke-dashoffset: 0;/);
  assert.match(m[1], /transition: none;/);
});

test('InfiniteLine: desenarea o face un IntersectionObserver, nu un ScrollTrigger', () => {
  assert.match(LINE, /new IntersectionObserver/);
  assert.doesNotMatch(LINE, /ScrollTrigger|gsap/);
});

test('InfiniteLine: folosita sub titlurile Verticale, Spatii, Jurnal si la formular (fara bara dreapta verde)', () => {
  for (const f of ['FourVerticals.astro', 'Spaces.astro', 'JournalSection.astro']) {
    assert.match(read(f), /<InfiniteLine width="200px" class="mx-auto mt-5" sync \/>/, f);
  }
  const form = read('CaptureForm.astro');
  assert.match(form, /<InfiniteLine class="mx-auto mt-4 mb-4" sync \/>/);
  assert.doesNotMatch(form, /h-0\.5 bg-accent/);
  assert.doesNotMatch(form, /section-container pt-14/);
});

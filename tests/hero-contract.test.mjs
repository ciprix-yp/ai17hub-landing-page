import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import gsap from 'gsap';

const HERO = readFileSync(new URL('../src/components/HeroSlideshow.astro', import.meta.url), 'utf8');
const LAYOUT = readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');

test('hero: Ken Burns dureaza exact un pas (STEP), cu resetul scale la sfarsitul pasului', () => {
  assert.match(HERO, /fromTo\(prev, \{ scale: 1 \}, \{ scale: 1\.08, duration: STEP, ease: 'none', immediateRender: false \}, t0\)/);
  assert.match(HERO, /slideshow\.set\(prev, \{ scale: 1 \}, t0 \+ STEP\)/);
});

test('hero: aceeasi structura de timeline, cu GSAP real, nu face salt de scale la reluarea ciclului si pastreaza opacitatile', () => {
  const n = 15;
  const STEP = 4.9;
  const slides = Array.from({ length: n }, (_, i) => ({ o: i ? 0 : 1, scale: 1 }));
  gsap.ticker.lagSmoothing(0);
  const tl = gsap.timeline({ repeat: -1, paused: true });
  slides.forEach((prev, i) => {
    const next = slides[(i + 1) % n];
    const t0 = i * STEP;
    tl.fromTo(prev, { scale: 1 }, { scale: 1.08, duration: STEP, ease: 'none', immediateRender: false }, t0);
    tl.to(next, { o: 1, duration: 1.4, ease: 'power2.inOut' }, t0 + 3.5);
    tl.to(prev, { o: 0, duration: 1.4, ease: 'power2.inOut' }, t0 + 3.5);
    tl.set(prev, { scale: 1 }, t0 + STEP);
  });
  let worst = 0;
  let before = null;
  for (let t = 0; t < n * STEP * 3; t += 1 / 60) {
    tl.totalTime(t);
    const snap = slides.map((s) => ({ ...s }));
    if (before) {
      snap.forEach((s, k) => {
        if (Math.max(s.o, before[k].o) > 0.02) worst = Math.max(worst, Math.abs(s.scale - before[k].scale));
      });
    }
    before = snap;
  }
  assert.ok(worst < 0.005, `salt de scale ${worst}`);
  tl.totalTime(n * STEP * 2 + 0.01);
  assert.deepEqual(slides.map((s) => Math.round(s.o * 100) / 100), [1, ...Array(n - 1).fill(0)], 'opacitatile dupa 2 cicluri');
  tl.kill();
});

test('hero: crossfade-ul asteapta imaginea urmatoare neincarcata; sizes tine cont de ecranele portret', () => {
  assert.match(HERO, /const SIZES = 'max\(100vw, 140svh\)'/);
  assert.match(HERO, /isReady\(next\)/);
  assert.match(HERO, /waitingFor = next;\s*slideshow\.pause\(\)/);
  assert.match(HERO, /img\.addEventListener\('error'/);
});

test('rotator global: flag busy la reluare si id-ul rezervat imediat', () => {
  assert.match(LAYOUT, /if \(!busy\) schedule\(800\)/);
  const idx = LAYOUT.indexOf('const next = getNextRender();');
  assert.ok(idx > 0);
  assert.match(LAYOUT.slice(idx, idx + 260), /slotCurrentRender\.set\(img, next\.id\)/);
});

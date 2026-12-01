import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlideGate, isReady } from '../src/lib/hero-slideshow.js';

// Fake-uri minimale: imaginea cu evenimente declansate de test, timeline-ul cu play/pause numarate.

/** `state`: 'ready' | 'loading' | 'failed' | 'empty' (fara src, ca slide-urile neatasate inca). */
function fakeImage(name, state = 'ready') {
  const listeners = { load: [], error: [] };
  const img = {
    name,
    srcset: 'x 1w',
    _src: state === 'empty' ? '' : `/${name}.webp`,
    // Ca in browser: o valoare noua pentru src porneste o cerere noua (complete devine false).
    get src() {
      return img._src;
    },
    set src(value) {
      img._src = value;
      img.complete = false;
      img.naturalWidth = 0;
    },
    currentSrc: state === 'empty' ? '' : `/${name}.webp`,
    complete: state === 'ready' || state === 'failed',
    naturalWidth: state === 'ready' ? 1600 : 0,
    addEventListener: (type, fn) => listeners[type].push(fn),
    getAttribute: (attr) => (attr === 'src' && img._src ? img._src : null),
    removeAttribute: (attr) => {
      if (attr === 'srcset') img.srcset = null;
    },
    /** Cererea s-a terminat: cu succes sau cu eroare, si evenimentul corespunzator. */
    settle(ok) {
      img.complete = true;
      img.naturalWidth = ok ? 1600 : 0;
      if (ok) img.currentSrc = img.src;
      for (const fn of listeners[ok ? 'load' : 'error']) fn();
    },
  };
  return img;
}

function setup(states, { paused = false, started = true } = {}) {
  const slides = states.map((s, i) => fakeImage(`s${i}`, s));
  const state = { paused, playing: false, loads: [] };
  const timeline = {
    play: () => {
      state.playing = true;
    },
    pause: () => {
      state.playing = false;
    },
  };
  const gate = createSlideGate({
    slides,
    timeline,
    isPaused: () => state.paused,
    load: (index) => {
      state.loads.push(index);
      const img = slides[index % slides.length];
      if (!img.getAttribute('src')) {
        img.src = `/${img.name}.webp`;
        img.complete = false;
      }
    },
  });
  if (started) {
    gate.start();
  }
  return { slides, state, gate };
}

test('isReady: doar complet si cu latime', () => {
  assert.equal(isReady({ complete: true, naturalWidth: 10 }), true);
  assert.equal(isReady({ complete: true, naturalWidth: 0 }), false);
  assert.equal(isReady({ complete: false, naturalWidth: 0 }), false);
});

test('slide-ul urmator gata: nu se asteapta nimic', () => {
  const { gate, state } = setup(['ready', 'ready']);
  gate.checkpoint(0);
  assert.equal(state.playing, true);
});

test('incarcare intarziata: pauza la crossfade, reia la load', () => {
  const { gate, state, slides } = setup(['ready', 'loading', 'empty']);
  gate.checkpoint(0);
  assert.equal(state.playing, false, 'asteapta imaginea');
  slides[1].settle(true);
  assert.equal(state.playing, true, 'reia la load');
});

test('slide-ul urmator fara src: cere incarcarea lui si asteapta', () => {
  const { gate, state, slides } = setup(['ready', 'empty']);
  gate.checkpoint(0);
  assert.deepEqual(state.loads, [1]);
  assert.equal(state.playing, false);
  slides[1].settle(true);
  assert.equal(state.playing, true);
});

test('eroare inainte de asteptare: slide-ul primeste imaginea curenta, apoi reia la load', () => {
  const { gate, state, slides } = setup(['ready', 'loading']);
  slides[1].settle(false); // error, nimeni nu asteapta inca
  gate.checkpoint(0);
  assert.equal(slides[1].src, '/s0.webp');
  assert.equal(slides[1].srcset, null);
  assert.equal(state.playing, false, 'asteapta fallback-ul');
  slides[1].settle(true);
  assert.equal(state.playing, true);
});

test('N1: eroare IN TIMPUL asteptarii => fallback si reluare (nu ramane blocat pe pauza)', () => {
  const { gate, state, slides } = setup(['ready', 'loading']);
  gate.checkpoint(0);
  assert.equal(state.playing, false, 'asteapta');
  slides[1].settle(false); // cererea esueaza cat timp timeline-ul asteapta
  assert.equal(slides[1].src, '/s0.webp', 'fallback: imaginea curenta');
  slides[1].settle(true); // fallback-ul se incarca
  assert.equal(state.playing, true, 'reluat');
});

test('N1: eroare in timpul asteptarii si fallback imposibil (si cel curent e stricat) => renunta la asteptare', () => {
  const { gate, state, slides } = setup(['failed', 'loading']);
  gate.checkpoint(0);
  assert.equal(state.playing, false);
  slides[1].settle(false);
  assert.equal(state.playing, true, 'slideshow-ul continua fara efect');
});

test('N1: fallback-ul esueaza si el => renunta la asteptare', () => {
  const { gate, state, slides } = setup(['ready', 'loading']);
  gate.checkpoint(0);
  slides[1].settle(false); // fallback pus
  slides[1].settle(false); // si fallback-ul esueaza
  assert.equal(state.playing, true);
});

test('eroare in timpul asteptarii cand utilizatorul a pus pauza: nu porneste, porneste la reluare', () => {
  const { gate, state, slides } = setup(['ready', 'loading']);
  gate.checkpoint(0);
  state.paused = true;
  gate.setPaused(true);
  slides[1].settle(false);
  slides[1].settle(false);
  assert.equal(state.playing, false, 'pauza respectata');
  state.paused = false;
  gate.setPaused(false);
  assert.equal(state.playing, true);
});

test('pauza in timpul asteptarii: load-ul nu reia in pauza; reluarea manuala porneste daca imaginea s-a rezolvat', () => {
  const { gate, state, slides } = setup(['ready', 'loading']);
  gate.checkpoint(0);
  state.paused = true;
  gate.setPaused(true);
  slides[1].settle(true);
  assert.equal(state.playing, false, 'in pauza ramane oprit');
  state.paused = false;
  gate.setPaused(false);
  assert.equal(state.playing, true, 'reluare manuala, desi waitingFor fusese setat');
});

test('reluare manuala cat imaginea inca se incarca: ramane oprit pana la load', () => {
  const { gate, state, slides } = setup(['ready', 'loading']);
  gate.checkpoint(0);
  state.paused = true;
  gate.setPaused(true);
  state.paused = false;
  gate.setPaused(false);
  assert.equal(state.playing, false);
  slides[1].settle(true);
  assert.equal(state.playing, true);
});

test('primul slide esuat inainte de listener (complete && naturalWidth 0): tratat ca esuat la reluarea ciclului', () => {
  const n = 3;
  const { gate, state, slides } = setup(['failed', 'ready', 'ready']);
  assert.equal(slides[0].complete && slides[0].naturalWidth === 0, true);
  // Ultimul slide ajunge la crossfade spre primul (cel stricat), fara niciun eveniment `error`.
  gate.checkpoint(n - 1);
  assert.equal(slides[0].src, '/s2.webp', 'primul slide primeste imaginea curenta');
  assert.equal(state.playing, false);
  slides[0].settle(true);
  assert.equal(state.playing, true);
});

test('primul slide esuat si fara fallback posibil: ciclul continua fara pauza', () => {
  const { gate, state } = setup(['failed', 'ready', 'failed']);
  gate.checkpoint(2); // curent (s2) stricat, urmator (s0) stricat
  assert.equal(state.playing, true);
});

test('slide fara src nu e socotit esuat (complete e true fara src)', () => {
  const { gate, state, slides } = setup(['ready', 'empty']);
  slides[1].complete = true; // ca in browser: <img> fara src
  gate.checkpoint(0);
  assert.deepEqual(state.loads, [1]);
  assert.equal(state.playing, false);
});

test('pauza inainte de start: start nu porneste in pauza', () => {
  const { gate, state } = setup(['ready', 'ready'], { paused: true, started: false });
  gate.start();
  assert.equal(state.playing, false);
});

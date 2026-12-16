import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, ROUTE_KEYS, pathFor, pathForIn, alternatesFor, keyForPath, liveRoutes, isLive, isBuilt, builtRoutes } from '../src/i18n/routes.ts';

const SAMPLE_SLUG = 'conferinta-2026';
const params = (key) => (ROUTES[key].ro.path.includes('{slug}') ? { slug: SAMPLE_SLUG } : undefined);

// Snapshot: cheie, RO, EN, stare RO, stare EN.
const SNAPSHOT = [
  ['home', '/', '/en/', 'live', 'live'],
  ['incubation', '/incubare/', '/en/incubation/', 'preview', 'preview'],
  ['spaces', '/spatii/', '/en/spaces/', 'preview', 'preview'],
  ['venue', '/inchiriere-sali/', '/en/venue-rental/', 'planned', 'planned'],
  ['lab', '/digital-lab/', '/en/digital-lab/', 'planned', 'planned'],
  ['partners', '/parteneri/', '/en/partners/', 'planned', 'planned'],
  ['events', '/evenimente/', '/en/events/', 'live', 'live'],
  ['event', '/evenimente/{slug}/', '/en/events/{slug}/', 'planned', 'planned'],
  ['about', '/despre/', '/en/about/', 'planned', 'planned'],
  ['contact', '/contact/', '/en/contact/', 'planned', 'planned'],
  ['privacy', '/legal/confidentialitate/', '/en/legal/privacy/', 'live', 'live'],
  ['cookies', '/legal/cookies/', '/en/legal/cookies/', 'live', 'live'],
  ['terms', '/legal/termeni/', '/en/legal/terms/', 'live', 'planned'],
  ['confirm', '/confirmare/', '/en/confirmation/', 'planned', 'planned'],
  ['404', '/404', '/en/404', 'live', 'live'],
  ['journal', '/jurnal/', '/en/journal/', 'live', 'live'],
  ['article', '/jurnal/{slug}/', '/en/journal/{slug}/', 'live', 'live'],
  ['lab-bim', '/digital-lab/modelare-bim/', '/en/digital-lab/bim-modeling/', 'planned', 'planned'],
  ['lab-lidar', '/digital-lab/scanare-lidar/', '/en/digital-lab/lidar-scanning/', 'planned', 'planned'],
  ['lab-urban', '/digital-lab/urban-intelligence/', '/en/digital-lab/urban-intelligence/', 'planned', 'planned'],
  ['lab-energy', '/digital-lab/eficienta-energetica/', '/en/digital-lab/energy-efficiency/', 'planned', 'planned'],
  ['community', '/comunitate/', '/en/community/', 'planned', 'planned'],
];

test('adresele sunt înghețate (snapshot al întregului tabel)', () => {
  // Ordinea din snapshot, nu a obiectului (cheile numerice, ca „404”, sunt ordonate primele de JS).
  assert.deepEqual([...ROUTE_KEYS].sort(), SNAPSHOT.map(([k]) => k).sort(), 'Setul de chei s-a schimbat: actualizează snapshot-ul doar cu aprobare.');
  const actual = SNAPSHOT.map(([k]) => [k, ROUTES[k].ro.path, ROUTES[k].en.path, ROUTES[k].ro.status, ROUTES[k].en.status]);
  assert.deepEqual(
    actual,
    SNAPSHOT,
    'Adresele site-ului sunt ÎNGHEȚATE: au fost aprobate, iar linkurile externe și motoarele de căutare se bazează pe ele. ' +
      'Orice schimbare de slug cere redirect 301 de la adresa veche și aprobare explicită. ' +
      'Abia după aceea actualizează SNAPSHOT-ul din acest test (o schimbare de stare live/planned e permisă când pagina chiar apare).',
  );
});

test('22 de chei', () => {
  assert.equal(ROUTE_KEYS.length, 22);
});

test('slug-uri unice: RO, EN și global', () => {
  const ro = ROUTE_KEYS.map((k) => ROUTES[k].ro.path);
  const en = ROUTE_KEYS.map((k) => ROUTES[k].en.path);
  assert.equal(new Set(ro).size, ro.length, 'duplicate în RO');
  assert.equal(new Set(en).size, en.length, 'duplicate în EN');
  assert.equal(new Set([...ro, ...en]).size, ro.length + en.length, 'duplicate între RO și EN');
});

test('format: litere mici, cifre, cratimă, slash final (excepție /404)', () => {
  for (const key of ROUTE_KEYS) {
    for (const lang of ['ro', 'en']) {
      const { path } = ROUTES[key][lang];
      assert.match(path, /^\/[a-z0-9{}/-]*$/, `${key}/${lang}: caractere nepermise în ${path}`);
      assert.ok(!path.includes('//'), `${key}/${lang}: // în ${path}`);
      if (key === '404') assert.ok(!path.endsWith('/') || path === '/', `${key}/${lang}: /404 nu are slash final`);
      else assert.ok(path.endsWith('/'), `${key}/${lang}: lipsește slash-ul final în ${path}`);
      for (const seg of path.split('/').filter(Boolean)) {
        assert.match(seg, /^(?:\{slug\}|[a-z0-9]+(?:-[a-z0-9]+)*)$/, `${key}/${lang}: segment invalid "${seg}"`);
      }
    }
  }
});

test('perechi RO/EN: EN începe cu /en/, RO nu; același număr de segmente dinamice', () => {
  for (const key of ROUTE_KEYS) {
    const { ro, en } = ROUTES[key];
    assert.ok(en.path === '/en' || en.path.startsWith('/en/'), `${key}: EN trebuie să înceapă cu /en/`);
    assert.ok(!(ro.path === '/en' || ro.path.startsWith('/en/')), `${key}: RO nu are voie să înceapă cu /en/`);
    assert.equal(ro.path.includes('{slug}'), en.path.includes('{slug}'), `${key}: {slug} trebuie în ambele limbi`);
  }
});

test('stări: live pentru ce există azi, planned restul', () => {
  const live = liveRoutes().map((r) => `${r.key}:${r.lang}`).sort();
  assert.deepEqual(live, ['404:en', '404:ro', 'article:en', 'article:ro', 'cookies:en', 'cookies:ro', 'events:en', 'events:ro', 'home:en', 'home:ro', 'journal:en', 'journal:ro', 'privacy:en', 'privacy:ro', 'terms:ro']);
  assert.equal(isLive('terms', 'ro'), true);
  assert.equal(isLive('terms', 'en'), false);
});

const LIVE_KEYS = ['404:en', '404:ro', 'article:en', 'article:ro', 'cookies:en', 'cookies:ro', 'events:en', 'events:ro', 'home:en', 'home:ro', 'journal:en', 'journal:ro', 'privacy:en', 'privacy:ro', 'terms:ro'];
const PREVIEW_KEYS = ['incubation:en', 'incubation:ro', 'spaces:en', 'spaces:ro'];
const tags = (routes) => routes.map((r) => `${r.key}:${r.lang}`).sort();

test('preview: isLive rămâne strict (doar live); isBuilt include preview doar cu drafts', () => {
  for (const key of ['incubation', 'spaces']) {
    for (const lang of ['ro', 'en']) {
      assert.equal(ROUTES[key][lang].status, 'preview');
      assert.equal(isLive(key, lang), false, `${key}/${lang}`);
      assert.equal(isBuilt(key, lang, false), false, `${key}/${lang} fără drafts`);
      assert.equal(isBuilt(key, lang, true), true, `${key}/${lang} cu drafts`);
    }
  }
  // `planned` nu se construiește niciodată; `live` se construiește mereu.
  assert.equal(isBuilt('lab', 'ro', true), false);
  assert.equal(isBuilt('home', 'ro', false), true);
  assert.equal(isBuilt('terms', 'en', true), false);
});

test('builtRoutes(false) = liveRoutes(); builtRoutes(true) adaugă exact rutele preview', () => {
  assert.deepEqual(tags(builtRoutes(false)), LIVE_KEYS);
  assert.deepEqual(tags(liveRoutes()), LIVE_KEYS);
  assert.deepEqual(tags(builtRoutes(true)), [...LIVE_KEYS, ...PREVIEW_KEYS].sort());
});

test('paginile live nu trimit spre preview: alternatesFor nu include variantele preview', () => {
  assert.deepEqual(alternatesFor('incubation'), {});
  assert.deepEqual(alternatesFor('spaces'), {});
});

test('pathFor: rute statice și dinamice', () => {
  assert.equal(pathFor('home', 'en'), '/en/');
  assert.equal(pathFor('event', 'ro', { slug: 'x' }), '/evenimente/x/');
  assert.equal(pathFor('event', 'en', { slug: 'x' }), '/en/events/x/');
  assert.equal(pathFor('article', 'ro', { slug: 'a-1' }), '/jurnal/a-1/');
  assert.throws(() => pathFor('event', 'ro'));
  assert.throws(() => pathFor('event', 'ro', { slug: 'Ab/c' }));
});

test('keyForPath e inversa lui pathFor, pe toate cheile și limbile', () => {
  for (const key of ROUTE_KEYS) {
    for (const lang of ['ro', 'en']) {
      const p = params(key);
      const path = pathFor(key, lang, p);
      const got = keyForPath(path);
      assert.deepEqual(got, { key, lang, ...(p ? { slug: p.slug } : {}) }, `${key}/${lang}: ${path}`);
    }
  }
});

test('keyForPath: tolerant la slash final, respinge necunoscutele', () => {
  assert.deepEqual(keyForPath('/incubare'), { key: 'incubation', lang: 'ro' });
  assert.deepEqual(keyForPath('/en/legal/privacy'), { key: 'privacy', lang: 'en' });
  assert.deepEqual(keyForPath('/404/'), { key: '404', lang: 'ro' });
  assert.deepEqual(keyForPath('/en'), { key: 'home', lang: 'en' });
  assert.deepEqual(keyForPath('/evenimente/x'), { key: 'event', lang: 'ro', slug: 'x' });
  assert.equal(keyForPath('/nu-exista/'), null);
  assert.equal(keyForPath('/evenimente/a/b/'), null);
  assert.equal(keyForPath('/evenimente/Ab/'), null);
});

test('alternatesFor: perechi RO/EN cu x-default spre RO', () => {
  assert.deepEqual(alternatesFor('home'), { ro: '/', en: '/en/', 'x-default': '/' });
  assert.deepEqual(alternatesFor('privacy'), { ro: '/legal/confidentialitate/', en: '/en/legal/privacy/', 'x-default': '/legal/confidentialitate/' });
});

test('alternatesFor: terms nu are alternată EN (planned)', () => {
  const alt = alternatesFor('terms');
  assert.equal(alt.en, undefined);
  assert.deepEqual(alt, { ro: '/legal/termeni/', 'x-default': '/legal/termeni/' });
});

test('alternatesFor: pagină planned în ambele limbi nu are alternate', () => {
  assert.deepEqual(alternatesFor('incubation'), {});
});

test('rutele EN live (statice) au o ramură în catch-all; altfel ar randa pagina principală la adresa lor', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/pages/en/[...slug].astro', import.meta.url), 'utf8');
  const { existsSync } = await import('node:fs');
  // Rutele cu fișier propriu (vezi testul următor) nu trec prin catch-all.
  const keys = liveRoutes()
    .filter((r) => r.lang === 'en' && r.key !== 'home' && !r.path.includes('{slug}') && !existsSync(new URL(`../src/pages${r.path}[...p].astro`, import.meta.url)))
    .map((r) => r.key);
  assert.ok(keys.length > 0);
  for (const key of keys) {
    assert.ok(src.includes(`key === '${key}'`), `ruta EN live „${key}” nu are ramură în src/pages/en/[...slug].astro: ar randa pagina principală`);
  }
});

test('rutele preview au fișier propriu: src/pages<adresa>[...p].astro, care generează exact cheia lor (nu trec prin catch-all)', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  for (const key of ROUTE_KEYS) {
    for (const lang of ['ro', 'en']) {
      const { status, path } = ROUTES[key][lang];
      if (status !== 'preview' || path.includes('{slug}')) continue;
      const url = new URL(`../src/pages${path}[...p].astro`, import.meta.url);
      assert.ok(existsSync(url), `ruta preview ${key}/${lang} (${path}) nu are fișier propriu`);
      assert.ok(readFileSync(url, 'utf8').includes(`r.key === '${key}' && r.lang === '${lang}'`), `${path}: fișierul nu generează cheia ${key}/${lang}`);
    }
  }
});

test('keyForPath: două treceri, rutele statice au prioritate; pathFor respinge slug-uri care ar coliziona cu o rută statică', () => {
  // Toate adresele statice din hartă se rezolvă la ele însele, nu la o rută dinamică cu același prefix.
  for (const key of ROUTE_KEYS) {
    for (const lang of ['ro', 'en']) {
      const { path } = ROUTES[key][lang];
      if (path.includes('{slug}')) continue;
      const got = keyForPath(path);
      assert.deepEqual(got, { key, lang }, `${key}/${lang}: ${path}`);
      assert.equal(got.slug, undefined);
    }
  }
  // Lista derivată din hartă: niciun slug generat dintr-o adresă statică de sub prefixul unei rute dinamice nu e acceptat.
  for (const key of ROUTE_KEYS) {
    for (const lang of ['ro', 'en']) {
      const dyn = ROUTES[key][lang].path;
      if (!dyn.includes('{slug}')) continue;
      const [prefix] = dyn.split('{slug}');
      for (const other of ROUTE_KEYS) {
        const sp = ROUTES[other][lang].path;
        if (sp.includes('{slug}') || !sp.startsWith(prefix) || sp === prefix) continue;
        const slug = sp.slice(prefix.length).replace(/\/$/, '');
        if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) assert.throws(() => pathFor(key, lang, { slug }), /coliziona/, `${key}/${lang}: ${slug}`);
      }
    }
  }
  assert.equal(pathFor('event', 'ro', { slug: 'x' }), '/evenimente/x/');
});

test('pathForIn: pe o hartă sintetică, slug-ul care coliziona cu o rută statică de sub același prefix e respins', () => {
  const variant = (path) => ({ path, status: 'planned' });
  const fake = {
    list: { ro: variant('/x/{slug}/'), en: variant('/en/x/{slug}/') },
    archive: { ro: variant('/x/arhiva/'), en: variant('/en/x/archive/') },
  };
  assert.throws(() => pathForIn(fake, 'list', 'ro', { slug: 'arhiva' }), /coliziona/);
  assert.throws(() => pathForIn(fake, 'list', 'en', { slug: 'archive' }), /coliziona/);
  assert.equal(pathForIn(fake, 'list', 'ro', { slug: 'altceva' }), '/x/altceva/');
  // Colizunea e pe limbă: „arhiva” nu e rută statică în EN.
  assert.equal(pathForIn(fake, 'list', 'en', { slug: 'arhiva' }), '/en/x/arhiva/');
  assert.equal(pathForIn(fake, 'archive', 'ro'), '/x/arhiva/');
});

test('catch-all EN: lista de chei permise e exact rutele EN live statice și are throw pentru restul', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/pages/en/[...slug].astro', import.meta.url), 'utf8');
  const m = /if \(!\[([^\]]*)\]\.includes\(key \?\? ''\)\) \{\s*throw new Error/.exec(src);
  assert.ok(m, 'lipsește garda cu throw pentru cheia live fără pagină în src/pages/en/[...slug].astro');
  const allowed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
  const live = liveRoutes().filter((r) => r.lang === 'en' && !r.path.includes('{slug}')).map((r) => r.key).sort();
  assert.deepEqual(allowed, live, 'lista din catch-all nu coincide cu rutele EN live statice din hartă');
});

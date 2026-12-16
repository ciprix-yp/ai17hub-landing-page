import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const SCRIPT = fileURLToPath(new URL('../scripts/check-content.mjs', import.meta.url));
const run = (dir) => spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });

function withContent(files, fn) {
  const root = mkdtempSync(join(tmpdir(), 'check-content-'));
  try {
    for (const [path, slug] of Object.entries(files)) {
      mkdirSync(join(root, path.split('/')[0]), { recursive: true });
      writeFileSync(join(root, path), `---\nslug: "${slug}"\ntitle: x\n---\n`);
    }
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('check-content: perechea RO/EN completă trece, inclusiv conținutul real din repo', () => {
  withContent({ 'archive/fomo-2026.ro.md': 'fomo-2026', 'archive/fomo-2026.en.md': 'fomo-2026' }, (root) => {
    assert.equal(run(root).status, 0);
  });
  const real = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(real.status, 0, real.stderr);
});

test('check-content: lipsa perechii de limbă din archive oprește build-ul (cod 1, fișierul lipsă numit)', () => {
  withContent({ 'archive/fomo-2026.ro.md': 'fomo-2026' }, (root) => {
    const r = run(root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /archive\/fomo-2026\.en\.md/);
    assert.match(r.stderr, /lipsește/);
  });
});

test('check-content: slug duplicat și slug lipsă sunt erori', () => {
  withContent(
    { 'archive/a.ro.md': 'la-fel', 'archive/a.en.md': 'a-en', 'archive/b.ro.md': 'la-fel', 'archive/b.en.md': 'b-en' },
    (root) => assert.match(run(root).stderr, /duplicat/),
  );
  withContent({ 'archive/a.ro.md': '', 'archive/a.en.md': 'a-en' }, (root) => {
    const r = run(root);
    assert.equal(r.status, 1);
  });
});

test('check-content: kind, date sau foto diferite între RO și EN la archive pică build-ul (mesaj clar)', () => {
  const fm = (kind, date, photos = []) =>
    `---\nslug: "x"\nkind: ${kind}\ndate: "${date}"\n${photos.length ? `photos:\n${photos.map((p) => `  - image: "${p}"\n    alt: "descriere lungă"`).join('\n')}\n` : ''}---\n`;
  const run2 = (ro, en) => {
    const root = mkdtempSync(join(tmpdir(), 'check-content-'));
    try {
      mkdirSync(join(root, 'archive'));
      writeFileSync(join(root, 'archive', 'x.ro.md'), ro);
      writeFileSync(join(root, 'archive', 'x.en.md'), en);
      return run(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  assert.equal(run2(fm('award', '2026-05-24'), fm('award', '2026-05-24')).status, 0);
  assert.equal(run2(fm('award', '2026-05-24', ['../a.jpg']), fm('award', '2026-05-24', ['../a.jpg'])).status, 0);
  for (const [en, field] of [[fm('nomination', '2026-05-24'), 'kind'], [fm('award', '2026-05-25'), 'date'], [fm('award', '2026-05-24', ['../a.jpg']), 'photos']]) {
    const r = run2(fm('award', '2026-05-24'), en);
    assert.equal(r.status, 1, field);
    assert.match(r.stderr, new RegExp(`archive/x\\.en\\.md: câmpul „${field}” diferă între RO`), field);
  }
});

test('check-content: image sau galeria diferite între RO și EN la journal pică build-ul; doar textele pot diferi', () => {
  const fm = (hero, gallery, alt = 'descriere lungă') =>
    `---\nslug: "x"\n${hero ? `image: "${hero}"\nimageAlt: "${alt}"\n` : ''}${gallery.length ? `gallery:\n${gallery.map((p) => `  - image: "${p}"\n    alt: "${alt}"`).join('\n')}\n` : ''}credit: "${alt}"\n---\n`;
  const run2 = (ro, en) => {
    const root = mkdtempSync(join(tmpdir(), 'check-content-'));
    try {
      mkdirSync(join(root, 'journal'));
      writeFileSync(join(root, 'journal', 'x.ro.md'), ro);
      writeFileSync(join(root, 'journal', 'x.en.md'), en);
      return run(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const base = fm('../h.jpg', ['../a.jpg', '../b.jpg']);
  assert.equal(run2(base, fm('../h.jpg', ['../a.jpg', '../b.jpg'], 'altă descriere, în engleză')).status, 0, 'alt/credit diferite sunt permise');
  for (const [en, field] of [
    [fm('../h2.jpg', ['../a.jpg', '../b.jpg']), 'image'],
    [fm('../h.jpg', ['../b.jpg', '../a.jpg']), 'gallery'],
    [fm('../h.jpg', ['../a.jpg']), 'gallery'],
    [fm('../h.jpg', ['../a.jpg', '../b.jpg', '../c.jpg']), 'gallery'],
  ]) {
    const r = run2(base, en);
    assert.equal(r.status, 1, field);
    assert.ok(r.stderr.includes(`journal/x.en.md: câmpul „${field}” diferă între RO`), `${field}: ${r.stderr}`);
  }
});

test('check-content: archive.article spre un articol inexistent din journal pică build-ul; cu articol existent trece', () => {
  const root = mkdtempSync(join(tmpdir(), 'check-content-'));
  try {
    mkdirSync(join(root, 'archive'));
    mkdirSync(join(root, 'journal'));
    const archive = (lang, article) => `---\nslug: "x"\nkind: award\ndate: "2026-12-04"\narticle: "${article}"\n---\n${lang}\n`;
    const post = (slug) => `---\nslug: "${slug}"\n---\n`;
    for (const lang of ['ro', 'en']) {
      writeFileSync(join(root, 'archive', `x.${lang}.md`), archive(lang, 'art-real'));
      writeFileSync(join(root, 'journal', `art-real.${lang}.md`), post('art-real'));
    }
    assert.equal(run(root).status, 0, 'articol existent');
    for (const lang of ['ro', 'en']) writeFileSync(join(root, 'archive', `x.${lang}.md`), archive(lang, 'art-lipsa'));
    const r = run(root);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('archive/x.ro.md: câmpul „article” trimite la „art-lipsa”'), r.stderr);
    writeFileSync(join(root, 'archive', 'x.en.md'), archive('en', 'art-real'));
    assert.match(run(root).stderr, /câmpul „article” diferă între RO/, 'paritate');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { blog, blogPosting, articleBreadcrumbs, serializeJsonLd, ORGANIZATION_ID } from '../src/lib/seo.ts';
import { journalDay, sortJournal, journalSeo } from '../src/lib/journal.ts';
import { isExternalHref, markExternalLinks } from '../src/lib/external-links.ts';

const URL_RO = 'https://ai17hub.ro/jurnal/un-articol/';
const POST = { lang: 'ro', headline: 'Titlu', description: 'Descriere', datePublished: '2026-12-16', url: URL_RO };

test('blogPosting: câmpurile cerute, dateModified = datePublished, publisher/author = organizația', () => {
  const p = blogPosting({ ...POST, about: { name: 'Premiu', url: 'https://example.com/p/' } });
  assert.equal(p['@context'], 'https://schema.org');
  assert.equal(p['@type'], 'BlogPosting');
  assert.equal(p.headline, 'Titlu');
  assert.equal(p.datePublished, '2026-12-16');
  assert.equal(p.dateModified, '2026-12-16');
  assert.equal(p.inLanguage, 'ro');
  assert.deepEqual(p.mainEntityOfPage, { '@type': 'WebPage', '@id': URL_RO });
  assert.equal(p.author['@id'], ORGANIZATION_ID);
  assert.equal(p.publisher['@id'], ORGANIZATION_ID);
  assert.deepEqual(p.about, { '@type': 'Thing', name: 'Premiu', url: 'https://example.com/p/' });
});

test('blogPosting: image doar când există poze; about doar când e dat', () => {
  const none = blogPosting(POST);
  assert.ok(!('image' in none) && !('about' in none));
  assert.ok(!('image' in blogPosting({ ...POST, images: [] })));
  assert.deepEqual(blogPosting({ ...POST, images: ['https://ai17hub.ro/a.jpg'] }).image, ['https://ai17hub.ro/a.jpg']);
});

test('blogPosting: respinge câmpuri goale și date invalide', () => {
  assert.throws(() => blogPosting({ ...POST, headline: ' ' }), /headline/);
  assert.throws(() => blogPosting({ ...POST, description: '' }), /description/);
  assert.throws(() => blogPosting({ ...POST, url: '' }), /url/);
  for (const bad of ['2026-02-30', '16.12.2026', '2026-12-16T10:00:00Z', '', 'azi']) {
    assert.throws(() => blogPosting({ ...POST, datePublished: bad }), /datePublished/, bad);
  }
});

test('blog: listează articolele în blogPost și respinge date invalide', () => {
  const b = blog({ lang: 'en', name: 'Journal', description: 'Desc', url: 'https://ai17hub.ro/en/journal/', posts: [{ headline: 'H', datePublished: '2026-12-16', url: 'https://ai17hub.ro/en/journal/h/' }] });
  assert.equal(b['@type'], 'Blog');
  assert.equal(b.inLanguage, 'en');
  assert.deepEqual(b.blogPost, [{ '@type': 'BlogPosting', headline: 'H', datePublished: '2026-12-16', url: 'https://ai17hub.ro/en/journal/h/' }]);
  assert.throws(() => blog({ lang: 'en', name: 'J', description: 'D', url: 'u', posts: [{ headline: 'H', datePublished: 'x', url: 'u' }] }), /datePublished/);
  assert.deepEqual(blog({ lang: 'en', name: 'J', description: 'D', url: 'u', posts: [] }).blogPost, []);
});

test('articleBreadcrumbs: Acasă / Jurnal / Articol, cu adrese absolute din harta de rute', () => {
  const ro = articleBreadcrumbs('ro', 'Jurnal', 'Titlu', 'un-articol');
  assert.deepEqual(ro.itemListElement.map((i) => [i.position, i.name, i.item]), [
    [1, 'Acasă', 'https://ai17hub.ro/'],
    [2, 'Jurnal', 'https://ai17hub.ro/jurnal/'],
    [3, 'Titlu', URL_RO],
  ]);
  const en = articleBreadcrumbs('en', 'Journal', 'Title', 'an-article');
  assert.deepEqual(en.itemListElement.map((i) => i.item), ['https://ai17hub.ro/en/', 'https://ai17hub.ro/en/journal/', 'https://ai17hub.ro/en/journal/an-article/']);
  assert.throws(() => articleBreadcrumbs('ro', 'Jurnal', 'Titlu', 'Slug Rău'), /slug/);
});

test('serializeJsonLd: un titlu cu </script> nu poate închide scriptul', () => {
  assert.ok(!serializeJsonLd(blogPosting({ ...POST, headline: 'x</script><b>' })).includes('</script>'));
});

test('journalDay: ziua UTC din frontmatter (date: "2026-12-16" ajunge Date la miezul nopții UTC)', () => {
  assert.equal(journalDay(new Date('2026-12-16')), '2026-12-16');
  assert.equal(journalDay(new Date('2026-12-16T23:59:59Z')), '2026-12-16');
  assert.throws(() => journalDay(new Date('nope')), /invalidă/);
});

test('sortJournal: cele mai noi primele, la aceeași zi după cheie; nu modifică lista', () => {
  const a = { key: 'a', date: new Date('2026-01-01') };
  const b = { key: 'b', date: new Date('2026-06-01') };
  const c = { key: 'c', date: new Date('2026-06-01') };
  const input = [a, c, b];
  assert.deepEqual(sortJournal(input).map((e) => e.key), ['b', 'c', 'a']);
  assert.deepEqual(input.map((e) => e.key), ['a', 'c', 'b']);
});

test('journalSeo: articolul SHARE are titlu de pagină și subiect; o cheie necunoscută nu are nimic', () => {
  const seo = journalSeo('avram-iancu-17-hub-castigator-share-architecture-awards-2026');
  assert.equal(seo.metaTitle.ro, 'Avram Iancu 17 HUB câștigă la SHARE Architecture Awards 2026');
  assert.equal(seo.metaTitle.en, 'Avram Iancu 17 HUB Wins at SHARE Architecture Awards 2026');
  assert.equal(seo.about.url, 'https://awards.share-architects.com/winners-2026/');
  assert.deepEqual(journalSeo('constructor'), {});
  assert.deepEqual(journalSeo('altceva'), {});
});

test('isExternalHref: doar http(s) către alt host decât ai17hub.ro', () => {
  assert.equal(isExternalHref('https://awards.share-architects.com/winners-2026/'), true);
  assert.equal(isExternalHref('http://example.com'), true);
  for (const href of ['https://ai17hub.ro/evenimente/', 'https://www.ai17hub.ro/', '/evenimente/', '#galerie', 'mailto:office@ai17hub.ro', 'tel:+40746123553', 'javascript:alert(1)']) {
    assert.equal(isExternalHref(href), false, href);
  }
});

test('markExternalLinks: filă nouă + rel + text ascuns, în limba articolului; internele rămân', () => {
  const html = '<p>Vezi <a href="https://example.com/?a=1&amp;b=2">extern</a>, <a href="/evenimente/">intern</a> și <a href="https://ai17hub.ro/">site</a>.</p>';
  const ro = markExternalLinks(html, 'ro');
  assert.ok(ro.includes('<a href="https://example.com/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">extern<span class="sr-only"> (se deschide într-o filă nouă)</span></a>'));
  assert.ok(ro.includes('<a href="/evenimente/">intern</a>') && ro.includes('<a href="https://ai17hub.ro/">site</a>'));
  assert.ok(markExternalLinks(html, 'en').includes('<span class="sr-only"> (opens in a new tab)</span>'));
  assert.equal(markExternalLinks('<p>fără linkuri</p>', 'ro'), '<p>fără linkuri</p>');
  assert.equal(markExternalLinks('<p><abbr>x</abbr> <a href="https://e.com">neînchis', 'ro'), '<p><abbr>x</abbr> <a href="https://e.com">neînchis');
});

test('markExternalLinks: </abbr>, </aside>, </code> în link nu închid linkul; textul ascuns e la sfârșitul linkului', () => {
  const hint = '<span class="sr-only"> (se deschide într-o filă nouă)</span>';
  assert.equal(
    markExternalLinks('<a href="https://e.com"><abbr>X</abbr> y</a>', 'ro'),
    `<a href="https://e.com" target="_blank" rel="noopener noreferrer"><abbr>X</abbr> y${hint}</a>`,
  );
  assert.equal(
    markExternalLinks('<a href="https://e.com"><code>X</code> y</a>', 'ro'),
    `<a href="https://e.com" target="_blank" rel="noopener noreferrer"><code>X</code> y${hint}</a>`,
  );
  assert.equal(
    markExternalLinks('<a href="https://e.com"><aside>X</aside></a>', 'ro'),
    `<a href="https://e.com" target="_blank" rel="noopener noreferrer"><aside>X</aside>${hint}</a>`,
  );
});

test('markExternalLinks: un <a nepereche sau malformat se sare, fără buclă, iar linkurile bune rămân marcate', () => {
  const hint = '<span class="sr-only"> (se deschide într-o filă nouă)</span>';
  // `<a` fără `</a` după el (nepereche): se sare, textul rămâne; linkul valid dinaintea lui e marcat.
  const bad = '<p>sfârșit <a href="https://x.com">nepereche';
  assert.equal(
    markExternalLinks(`<a href="https://e.com">bun</a> ${bad}`, 'ro'),
    `<a href="https://e.com" target="_blank" rel="noopener noreferrer">bun${hint}</a> ${bad}`,
  );
  // Ghilimele neînchise: eticheta nu se parcurge, se sare peste ea fără buclă.
  assert.equal(markExternalLinks('<a href="https://x.com>rupt', 'ro'), '<a href="https://x.com>rupt');
  // Mai multe `<a` neparcurgibile la rând: se termină, textul rămâne.
  assert.equal(markExternalLinks('<a <a <a', 'ro'), '<a <a <a');
});

test('pozele articolului SHARE: fără EXIF/GPS/autor/aparat în fișiere (citire binară)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../src/assets/uploads/share-2026/', import.meta.url);
  const files = readdirSync(dir).filter((n) => n.endsWith('.jpg'));
  assert.equal(files.length, 9, 'hero + 8 poze în galerie');
  for (const name of files) {
    const bytes = readFileSync(new URL(name, dir));
    assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8], `${name}: JPEG`);
    const text = bytes.toString('latin1').toLowerCase();
    for (const marker of ['exif', 'gps', 'sandu', 'canon', 'http://ns.adobe.com/xap']) assert.ok(!text.includes(marker), `${name}: conține „${marker}”`);
    assert.ok(bytes.length < 500 * 1024, `${name}: ${bytes.length} octeți`);
  }
});

test('pozele articolului SHARE: nicio secțiune de metadate JPEG (APP1–APP15, COM) înainte de datele imaginii', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../src/assets/uploads/share-2026/', import.meta.url);
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.jpg'))) {
    const bytes = readFileSync(new URL(name, dir));
    let i = 2;
    const markers = [];
    while (i + 3 < bytes.length && bytes[i] === 0xff && bytes[i + 1] !== 0xda) {
      markers.push(bytes[i + 1]);
      i += 2 + bytes.readUInt16BE(i + 2);
    }
    const metadata = markers.filter((m) => (m >= 0xe1 && m <= 0xef) || m === 0xfe);
    assert.deepEqual(metadata, [], `${name}: secțiuni de metadate ${metadata.map((m) => m.toString(16))}`);
  }
});

test('galeria articolului SHARE: 8 poze în fiecare limbă, alt-uri distincte, fără afirmații pe care poza nu le arată', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../src/content/journal/', import.meta.url);
  for (const lang of ['ro', 'en']) {
    const file = `avram-iancu-17-hub-castigator-share-architecture-awards-2026.${lang}.md`;
    assert.ok(readdirSync(dir).includes(file), `articol ${lang}`);
    const front = readFileSync(new URL(file, dir), 'utf8').split('\n---\n')[0];
    const galleryAt = front.indexOf('\ngallery:');
    assert.ok(galleryAt !== -1, `${lang}: lipsește gallery`);
    const alts = front
      .slice(galleryAt)
      .split('\n')
      .filter((l) => l.trimStart().startsWith('alt: '))
      .map((l) => l.trimStart().slice(5).trim());
    assert.equal(alts.length, 8, `${lang}: 8 poze`);
    assert.equal(new Set(alts).size, 8, `${lang}: alt-urile trebuie să fie distincte`);
    for (const alt of alts) {
      assert.ok(alt.length >= 30 && alt.length <= 200, `${lang}: lungime alt (${alt.length}): ${alt}`);
      // Pozele arată și săli goale, expoziție, sculptură, machetă: un alt nu are voie să le numească laureați/câștigători.
      assert.ok(!/laurea|castig|câștig|winner|laureate|premiat|awarded/i.test(alt), `${lang}: alt cu afirmație despre premiu: ${alt}`);
    }
  }
});

test('isExternalHref: gazdă asemănătoare cu a site-ului și majuscule în schemă sau gazdă', () => {
  assert.equal(isExternalHref('https://ai17hub.ro.example.com/'), true);
  assert.equal(isExternalHref('https://notai17hub.ro/'), true);
  assert.equal(isExternalHref('HTTPS://EXAMPLE.COM/x'), true);
  assert.equal(isExternalHref('https://AI17HUB.RO/evenimente/'), false);
});

test('markExternalLinks: link care înconjoară o imagine și mai multe linkuri pe rând', () => {
  const out = markExternalLinks('<a href="https://e.com"><img src="a.webp" alt=""></a> <a href="/x/">i</a> <a href="https://f.com" title="t">f</a>', 'en');
  assert.equal(out.split('target="_blank"').length - 1, 2, 'două linkuri externe');
  assert.ok(out.includes('<a href="/x/">i</a>'));
  assert.ok(out.includes('<img src="a.webp" alt=""><span class="sr-only"> (opens in a new tab)</span></a>'));
  assert.ok(out.includes('<a href="https://f.com" title="t" target="_blank" rel="noopener noreferrer">f<span'));
});

test('markExternalLinks: un `>` în valoarea unui atribut nu taie eticheta', () => {
  const out = markExternalLinks('<p><a href="https://a.com" title="a > b">x</a></p>', 'ro');
  assert.equal(out, '<p><a href="https://a.com" title="a > b" target="_blank" rel="noopener noreferrer">x<span class="sr-only"> (se deschide într-o filă nouă)</span></a></p>');
});

test('markExternalLinks: target/rel existente se înlocuiesc (unul singur din fiecare)', () => {
  const out = markExternalLinks('<a href="https://e.com" target="_self" rel="nofollow">raw</a>', 'en');
  assert.equal(out.split('target=').length - 1, 1);
  assert.equal(out.split('rel=').length - 1, 1);
  assert.ok(out.includes('target="_blank"') && out.includes('rel="noopener noreferrer"') && !out.includes('_self') && !out.includes('nofollow'));
});

test('markExternalLinks: <A HREF>, ghilimele simple, fără ghilimele și atribute pe rânduri noi', () => {
  for (const src of [`<A HREF="https://e.com">u</A>`, `<a href='https://e.com'>u</a>`, '<a href=https://e.com>u</a>', '<a\nhref="https://e.com">u</a>', `<a title='a > b' href='https://e.com'>u</a>`]) {
    const out = markExternalLinks(src, 'ro');
    assert.ok(out.includes('target="_blank" rel="noopener noreferrer"'), src);
    assert.equal(out.split('sr-only').length - 1, 1, src);
  }
});

test('isExternalHref: //host (protocol-relative) și \\host sunt externe; căile relative nu', () => {
  assert.equal(isExternalHref('//evil.com/x'), true);
  assert.equal(isExternalHref('\\\\evil.com'), true);
  assert.equal(isExternalHref('//ai17hub.ro/x'), false);
  assert.equal(isExternalHref('../x/'), false);
  assert.ok(markExternalLinks('<a href="//evil.com">e</a>', 'ro').includes('target="_blank"'));
});

// Teste de build pentru Jurnal (listă + articol, RO și EN). NU are sufixul .test.mjs: e importat din capture-form.test.mjs,
// ca toate build-urile `astro build` să ruleze în serie (refolosește build-ul comun `openBuild`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBuild, read } from './legal-build.mjs';
import { decodeEntities, stripHtmlComments, stripElements } from './html-helpers.mjs';
import { ROUTES } from '../src/i18n/routes.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RO = JSON.parse(readFileSync(join(ROOT, 'src/i18n/ro.json'), 'utf8'));
const EN = JSON.parse(readFileSync(join(ROOT, 'src/i18n/en.json'), 'utf8'));

const SLUG = 'avram-iancu-17-hub-castigator-share-architecture-awards-2026';
const ORIGIN = 'https://ai17hub.ro';
const OFFICIAL = 'https://awards.share-architects.com/winners-2026/';

const PAGES = {
  'list-ro': { lang: 'ro', file: 'jurnal/index.html', path: '/jurnal/', other: `${ORIGIN}/en/journal/`, dict: RO, home: '/' },
  'list-en': { lang: 'en', file: 'en/journal/index.html', path: '/en/journal/', other: `${ORIGIN}/jurnal/`, dict: EN, home: '/en/' },
  'article-ro': { lang: 'ro', file: `jurnal/${SLUG}/index.html`, path: `/jurnal/${SLUG}/`, other: `${ORIGIN}/en/journal/${SLUG}/`, dict: RO, home: '/' },
  'article-en': { lang: 'en', file: `en/journal/${SLUG}/index.html`, path: `/en/journal/${SLUG}/`, other: `${ORIGIN}/jurnal/${SLUG}/`, dict: EN, home: '/en/' },
};
const urlOf = (p) => `${ORIGIN}${p.path}`;

const ARTICLE_TITLE = {
  ro: 'Avram Iancu 17 HUB, câștigător la SHARE Architecture Awards 2026',
  en: 'Avram Iancu 17 HUB, Winner at the SHARE Architecture Awards 2026',
};
const ARTICLE_META_TITLE = {
  ro: 'Avram Iancu 17 HUB câștigă la SHARE Architecture Awards 2026',
  en: 'Avram Iancu 17 HUB Wins at SHARE Architecture Awards 2026',
};

const tagAttr = (tag, name) => {
  for (const m of tag.matchAll(/\s([\w:-]+)="([^"]*)"/g)) if (m[1] === name) return decodeEntities(m[2]);
  return undefined;
};
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const metaContent = (html, key) => {
  const tag = [...html.matchAll(/<meta [^>]*>/g)].map((m) => m[0]).find((x) => tagAttr(x, 'name') === key || tagAttr(x, 'property') === key);
  return tag === undefined ? undefined : tagAttr(tag, 'content');
};
/** `og:image` al paginii (URL absolut). */
const ogImageOf = (html) => metaContent(html, 'og:image');
const titleOf = (html) => decodeEntities(html.match(/<title>([^<]*)<\/title>/)[1]);
/** Scoate etichetele (tot ce e între `<` și `>`), fără regex; entitățile se decodează după, deci `&lt;` nu devine etichetă. */
function stripTags(html) {
  let out = '';
  let depth = false;
  for (const ch of html) {
    if (ch === '<') depth = true;
    else if (ch === '>' && depth) depth = false;
    else if (!depth) out += ch;
  }
  return out;
}
/** Textul vizibil al paginii: fără script/style/comentarii/etichete, entitățile decodate, spații comprimate. */
const visibleText = (html) => decodeEntities(stripTags(stripElements(stripHtmlComments(html), ['script', 'style']))).split(/\s+/).join(' ');

test('Jurnal: rutele journal și article sunt live, în ambele limbi', () => {
  for (const key of ['journal', 'article']) for (const lang of ['ro', 'en']) assert.equal(ROUTES[key][lang].status, 'live', `${key}/${lang}`);
});

test('Jurnal: un singur H1, lang corect, canonical, hreflang reciproc (+ x-default)', () => {
  const dir = openBuild();
  for (const [name, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    assert.equal([...html.matchAll(/<h1[\s>]/g)].length, 1, `${name}: un singur H1`);
    assert.ok(html.includes(`<html lang="${p.lang}">`), name);
    assert.deepEqual([...html.matchAll(/<link rel="canonical"[^>]*>/g)].map((m) => tagAttr(m[0], 'href')), [urlOf(p)], `${name}: canonical`);
    const alts = Object.fromEntries([...html.matchAll(/<link rel="alternate"[^>]*>/g)].map((m) => [tagAttr(m[0], 'hreflang'), tagAttr(m[0], 'href')]));
    const [ro, en] = p.lang === 'ro' ? [urlOf(p), p.other] : [p.other, urlOf(p)];
    assert.deepEqual(alts, { ro, en, 'x-default': ro }, `${name}: hreflang`);
  }
});

test('Jurnal: titlurile și meta description (lista din i18n, articolul din text final)', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const dict = lang === 'ro' ? RO : EN;
    const list = read(dir, PAGES[`list-${lang}`].file);
    assert.equal(titleOf(list), dict['journalPage.metaTitle']);
    assert.equal(metaContent(list, 'description'), dict['journalPage.metaDescription']);
    assert.equal(decodeEntities(list.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1]), dict['journalPage.title']);
    const article = read(dir, PAGES[`article-${lang}`].file);
    assert.equal(titleOf(article), ARTICLE_META_TITLE[lang]);
    assert.equal(decodeEntities(article.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1]), ARTICLE_TITLE[lang]);
    const fm = readFileSync(join(ROOT, `src/content/journal/${SLUG}.${lang}.md`), 'utf8');
    assert.equal(metaContent(article, 'description'), fm.match(/^description: "(.*)"$/m)[1]);
    assert.equal(metaContent(article, 'og:type'), 'article');
    assert.equal(metaContent(article, 'article:published_time'), fm.match(/^date: "(.*)"$/m)[1]);
    assert.equal(metaContent(article, 'article:published_time'), '2026-12-16');
    assert.equal(metaContent(list, 'article:published_time'), undefined, 'lista nu are published_time');
  }
  assert.equal(RO['journalPage.metaTitle'], 'Jurnalul de proiect · AI17 HUB');
  assert.equal(EN['journalPage.metaTitle'], 'Project Journal · AI17 HUB');
  assert.equal(RO['journalPage.title'], 'Jurnalul de proiect');
  assert.equal(EN['journalPage.title'], 'Project Journal');
});

test('Jurnal: textele finale ale articolului apar neschimbate în HTML-ul construit (RO și EN)', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    // Textul ascuns „(se deschide într-o filă nouă)” (cititoare de ecran) nu face parte din textul articolului.
    const hint = `<span class="sr-only"> ${(lang === 'ro' ? RO : EN)['events.opensNew']}</span>`;
    const text = visibleText(read(dir, PAGES[`article-${lang}`].file).replaceAll(hint, ''));
    const body = readFileSync(join(ROOT, `src/content/journal/${SLUG}.${lang}.md`), 'utf8').split('\n---\n')[1];
    const paragraphs = body
      .split('\n\n')
      .map((b) => b.trim())
      .filter((b) => b !== '' && !b.startsWith('## '))
      .map((b) => b.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
    assert.equal(paragraphs.length, 4, `${lang}: 3 paragrafe + legenda`);
    for (const p of paragraphs) assert.ok(text.includes(p), `${lang}: lipsește „${p.slice(0, 60)}…”`);
    assert.ok(text.includes(lang === 'ro' ? 'Galerie foto' : 'Photo Gallery'), `${lang}: titlul galeriei`);
  }
  const ro = visibleText(read(dir, PAGES['article-ro'].file));
  assert.ok(ro.includes('„Office, Civic and Community, Commercial and Production”') && !ro.includes('"'), 'RO: ghilimele „…”');
  const en = visibleText(read(dir, PAGES['article-en'].file));
  assert.ok(en.includes('“Office, Civic and Community, Commercial and Production”') && en.includes('building’s'), 'EN: ghilimele “…” și apostrof tipografic');
});

test('Jurnal: BreadcrumbList (Acasă / Jurnal / Articol) pe articol, (Acasă / Jurnal) pe listă', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const dict = lang === 'ro' ? RO : EN;
    const art = PAGES[`article-${lang}`];
    const crumbs = ldBlocks(read(dir, art.file)).filter((b) => b['@type'] === 'BreadcrumbList');
    assert.equal(crumbs.length, 1, `${lang}: o singură BreadcrumbList`);
    assert.deepEqual(
      crumbs[0].itemListElement.map((i) => [i.position, i.name, i.item]),
      [
        [1, dict['breadcrumb.home'], `${ORIGIN}${art.home}`],
        [2, dict['journalPage.crumb'], urlOf(PAGES[`list-${lang}`])],
        [3, ARTICLE_TITLE[lang], urlOf(art)],
      ],
    );
    const list = ldBlocks(read(dir, PAGES[`list-${lang}`].file)).filter((b) => b['@type'] === 'BreadcrumbList');
    assert.deepEqual(list[0].itemListElement.map((i) => i.item), [`${ORIGIN}${art.home}`, urlOf(PAGES[`list-${lang}`])]);
  }
});

test('Jurnal: breadcrumb vizibil, cu pagina curentă marcată, pe articol și pe listă', () => {
  const dir = openBuild();
  for (const [name, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    assert.ok(html.includes(`<nav aria-label="${p.dict['breadcrumb.aria']}"`), name);
    const homeLinks = [...html.matchAll(/<a [^>]*>[^<]*<\/a>/g)].map((m) => m[0]).filter((a) => tagAttr(a, 'href') === p.home && a.endsWith(`>${p.dict['breadcrumb.home']}</a>`));
    assert.ok(homeLinks.length >= 1, `${name}: linkul Acasă din breadcrumb`);
    assert.match(html, /<span aria-current="page"[^>]*>[^<]+<\/span>/, name);
  }
  const html = read(dir, PAGES['article-ro'].file);
  assert.match(html, /<a href="\/jurnal\/"[^>]*>Jurnal<\/a>/, 'articol: linkul Jurnal din breadcrumb');
});

test('Jurnal: BlogPosting valid pe articol (headline, datePublished, inLanguage, description), cu image = poza principală', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const art = PAGES[`article-${lang}`];
    const posts = ldBlocks(read(dir, art.file)).filter((b) => b['@type'] === 'BlogPosting');
    assert.equal(posts.length, 1, `${lang}: un singur BlogPosting`);
    const [post] = posts;
    assert.equal(post['@context'], 'https://schema.org');
    assert.equal(post.headline, ARTICLE_TITLE[lang]);
    assert.equal(post.datePublished, '2026-12-16');
    assert.equal(post.dateModified, '2026-12-16');
    assert.equal(post.inLanguage, lang);
    assert.ok(post.description.length > 40);
    assert.equal(post.url, urlOf(art));
    assert.deepEqual(post.mainEntityOfPage, { '@type': 'WebPage', '@id': urlOf(art) });
    assert.equal(post.author['@type'], 'Organization');
    assert.equal(post.publisher['@type'], 'Organization');
    assert.deepEqual(post.about, { '@type': 'Thing', name: 'SHARE Architecture Awards 2026', url: OFFICIAL });
    assert.deepEqual(post.image, [ogImageOf(read(dir, art.file))], `${lang}: image = URL-ul absolut al pozei principale (ca og:image)`);
  }
});

test('Jurnal: Blog pe listă, cu articolul în blogPost', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const p = PAGES[`list-${lang}`];
    const blogs = ldBlocks(read(dir, p.file)).filter((b) => b['@type'] === 'Blog');
    assert.equal(blogs.length, 1, `${lang}: un singur Blog`);
    assert.equal(blogs[0].inLanguage, lang);
    assert.equal(blogs[0].url, urlOf(p));
    assert.deepEqual(blogs[0].blogPost, [
      { '@type': 'BlogPosting', headline: ARTICLE_TITLE[lang], datePublished: '2026-12-16', url: urlOf(PAGES[`article-${lang}`]) },
    ]);
  }
});

test('Jurnal: cardul din listă are titlu, dată formatată (UTC), categorie, descriere și link', () => {
  const dir = openBuild();
  const expected = { ro: ['16 decembrie 2026', 'Premii'], en: ['December 16, 2026', 'Awards'] };
  for (const lang of ['ro', 'en']) {
    const html = read(dir, PAGES[`list-${lang}`].file);
    const art = PAGES[`article-${lang}`];
    assert.ok(html.includes(`<time datetime="2026-12-16">${expected[lang][0]}</time>`), `${lang}: data`);
    assert.ok(visibleText(html).includes(expected[lang][1]), `${lang}: categoria`);
    assert.ok(html.includes(`href="${art.path}"`), `${lang}: link spre articol`);
    assert.ok(visibleText(html).includes(ARTICLE_TITLE[lang]), `${lang}: titlul`);
    const fm = readFileSync(join(ROOT, `src/content/journal/${SLUG}.${lang}.md`), 'utf8');
    assert.ok(visibleText(html).includes(fm.match(/^description: "(.*)"$/m)[1]), `${lang}: descrierea`);
  }
});

test('Jurnal: linkul extern din corp și „pagina oficială” se deschid în filă nouă, cu textul din i18n; „Înapoi la Evenimente” duce la Evenimente', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const dict = lang === 'ro' ? RO : EN;
    const html = read(dir, PAGES[`article-${lang}`].file);
    const externals = [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => tagAttr(a, 'href') === OFFICIAL);
    assert.equal(externals.length, 2, `${lang}: linkul din corp + linkul oficial`);
    for (const a of externals) {
      assert.equal(tagAttr(a, 'target'), '_blank');
      assert.equal(tagAttr(a, 'rel'), 'noopener noreferrer');
    }
    assert.ok(html.split(`<span class="sr-only"> ${dict['events.opensNew']}</span>`).length - 1 >= 2, `${lang}: textul ascuns la ambele linkuri`);
    const text = visibleText(html);
    assert.ok(text.includes(dict['journalPage.backToEvents']) && text.includes(dict['journalPage.officialShare'].replace('{name}', 'SHARE Architecture Awards 2026')), lang);
    const back = [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => tagAttr(a, 'href') === (lang === 'ro' ? '/evenimente/' : '/en/events/'));
    assert.ok(back.length >= 1, `${lang}: link spre Evenimente`);
  }
  assert.equal(RO['journalPage.backToEvents'], 'Înapoi la Evenimente');
  assert.equal(EN['journalPage.backToEvents'], 'Back to Events');
  assert.equal(RO['journalPage.officialShare'], 'Vezi pagina oficială: {name}');
  assert.equal(EN['journalPage.officialShare'], 'See the official page: {name}');
});

test('Jurnal: cele 4 URL-uri sunt în sitemap, articolul cu alternate reciproce', () => {
  const dir = openBuild();
  const sitemap = read(dir, 'sitemap-0.xml');
  for (const p of Object.values(PAGES)) assert.ok(sitemap.includes(`<loc>${urlOf(p)}</loc>`), urlOf(p));
  for (const [ro, en] of [[PAGES['list-ro'], PAGES['list-en']], [PAGES['article-ro'], PAGES['article-en']]]) {
    const links = `<xhtml:link rel="alternate" hreflang="ro" href="${urlOf(ro)}"/><xhtml:link rel="alternate" hreflang="en" href="${urlOf(en)}"/>`;
    assert.ok(sitemap.includes(`<loc>${urlOf(ro)}</loc>${links}`), `${ro.path}: alternate`);
    assert.ok(sitemap.includes(`<loc>${urlOf(en)}</loc>${links}`), `${en.path}: alternate`);
  }
});

test('Jurnal: comutatorul RO/EN din antet și din subsol duce la articolul pereche', () => {
  const dir = openBuild();
  for (const name of ['article-ro', 'article-en']) {
    const p = PAGES[name];
    const html = read(dir, p.file);
    const target = p.other.replace(ORIGIN, '');
    const switches = [...html.matchAll(/<a href="([^"]*)" class="[^"]*" hreflang="(?:ro|en)" lang="(?:ro|en)" aria-label="[^"]*">/g)].map((m) => m[1]);
    assert.ok(switches.length >= 1 && switches.every((h) => h === target), `${name}: ${switches.join(', ')} != ${target}`);
  }
});

test('Jurnal: fără intrări noi în antet/subsol, iar celelalte rute planned nu devin pagini', () => {
  const dir = openBuild();
  for (const file of ['index.html', 'en/index.html', 'evenimente/index.html']) {
    const html = read(dir, file);
    assert.ok(!html.includes('href="/jurnal/"') && !html.includes('href="/en/journal/"'), `${file}: nicio intrare spre Jurnal în navigare`);
  }
  for (const dirName of ['incubare', 'spatii', 'inchiriere-sali', 'digital-lab', 'parteneri', 'despre', 'contact', 'confirmare', 'comunitate']) {
    assert.throws(() => read(dir, `${dirName}/index.html`), /ENOENT/, dirName);
  }
});

/** Etichetele `<img>` din HTML (fără regex din date). */
const imgTags = (html) => [...html.matchAll(/<img [^>]*>/g)].map((m) => m[0]).filter((t) => (tagAttr(t, 'src') ?? '').startsWith('/_astro/'));
const SHARE_PHOTOS = (lang) => {
  const fm = readFileSync(join(ROOT, `src/content/journal/${SLUG}.${lang}.md`), 'utf8').split('\n---\n')[0];
  return {
    imageAlt: fm.match(/^imageAlt: "(.*)"$/m)[1],
    imageCaption: fm.match(/^imageCaption: "(.*)"$/m)[1],
    credit: fm.match(/^credit: "(.*)"$/m)[1],
    gallery: [...fm.matchAll(/^ {2}- image: "(.*)"\n {4}alt: "(.*)"$/gm)].map((m) => ({ image: m[1], alt: m[2] })),
  };
};

test('Jurnal: hero (fetchpriority, eager, srcset WebP, 3:2, dimensiuni) și legenda lui; nu e lazy', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const html = read(dir, PAGES[`article-${lang}`].file);
    const meta = SHARE_PHOTOS(lang);
    const hero = imgTags(html).filter((t) => (tagAttr(t, 'src') ?? '').includes('00-echipa-scena'));
    assert.equal(hero.length, 1, `${lang}: o singură poză principală`);
    const [img] = hero;
    assert.equal(tagAttr(img, 'alt'), meta.imageAlt);
    assert.equal(tagAttr(img, 'fetchpriority'), 'high');
    assert.equal(tagAttr(img, 'loading'), 'eager');
    assert.ok(img.includes('loading="eager"') && !img.includes('loading="lazy"'), `${lang}: hero nu e lazy`);
    assert.equal(tagAttr(img, 'width'), '1200');
    assert.equal(tagAttr(img, 'height'), '800');
    assert.ok(tagAttr(img, 'src').endsWith('.webp'));
    assert.ok(tagAttr(img, 'srcset').split(',').length >= 3 && tagAttr(img, 'sizes').includes('100vw'), `${lang}: srcset + sizes`);
    assert.ok(html.includes(`<figcaption`) && visibleText(html).includes(meta.imageCaption), `${lang}: legenda`);
    // Hero-ul e sub titlu/dată (după </header>) și înaintea corpului.
    const iHeader = html.indexOf('</header>');
    const iHero = html.indexOf(tagAttr(img, 'src'));
    const iBody = html.indexOf('journal-prose');
    assert.ok(iHeader < iHero && iHero < iBody, `${lang}: ordinea header, hero, corp`);
  }
});

test('Jurnal: galeria are 8 poze în ordine, cu alt real (diferit RO/EN), dimensiuni, lazy, link spre poza mare și credit', () => {
  const dir = openBuild();
  const alts = { ro: [], en: [] };
  for (const lang of ['ro', 'en']) {
    const dict = lang === 'ro' ? RO : EN;
    const html = read(dir, PAGES[`article-${lang}`].file);
    const meta = SHARE_PHOTOS(lang);
    assert.equal(meta.gallery.length, 8, `${lang}: 8 poze în frontmatter`);
    const start = html.indexOf('journal-gallery mt-8');
    assert.ok(start > html.indexOf('journal-prose'), `${lang}: galeria e după corp (sub „Galerie foto” și legendă)`);
    const gal = html.slice(start, html.indexOf('</ul>', start));
    assert.ok(gal.includes(`aria-label="${dict['journalPage.galleryAria']}"`) || html.slice(start - 200, start + 300).includes(dict['journalPage.galleryAria']), `${lang}: aria-label pe listă`);
    const imgs = imgTags(gal);
    assert.equal(imgs.length, 8, `${lang}: 8 imagini`);
    assert.equal([...gal.matchAll(/<figure[ >]/g)].length, 8, `${lang}: 8 figure`);
    const links = [...gal.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    assert.equal(links.length, 8, `${lang}: 8 linkuri`);
    imgs.forEach((img, i) => {
      const alt = tagAttr(img, 'alt');
      assert.equal(alt, meta.gallery[i].alt, `${lang}: alt #${i + 1}`);
      assert.ok(alt.length >= 10, `${lang}: alt real #${i + 1}`);
      alts[lang].push(alt);
      const w = Number(tagAttr(img, 'width'));
      const h = Number(tagAttr(img, 'height'));
      assert.ok(w > 0 && h > 0, `${lang}: width/height #${i + 1}`);
      assert.equal(h > w, i === 1, `${lang}: doar a doua poză e portret (#${i + 1})`);
      assert.equal(tagAttr(img, 'loading'), 'lazy', `${lang}: lazy #${i + 1}`);
      assert.equal(tagAttr(img, 'decoding'), 'async');
      assert.ok(tagAttr(img, 'srcset').split(',').length >= 3, `${lang}: srcset #${i + 1}`);
      assert.ok(tagAttr(img, 'src').includes(meta.gallery[i].image.split('/').pop().replace('.jpg', '')), `${lang}: ordinea fișierelor #${i + 1}`);
      const href = tagAttr(links[i], 'href');
      assert.ok(href.startsWith('/_astro/') && href.endsWith('.webp') && href !== tagAttr(img, 'src'), `${lang}: link spre varianta mare #${i + 1}`);
      const label = tagAttr(links[i], 'aria-label');
      assert.ok(label.includes(alt) && label.includes(lang === 'ro' ? 'se deschide poza mare' : 'opens the large photo'), `${lang}: aria-label #${i + 1}`);
      assert.ok(label.startsWith(lang === 'ro' ? `Fotografia ${i + 1} din 8` : `Photo ${i + 1} of 8`), `${lang}: numărul în aria-label`);
    });
    assert.ok(visibleText(html).includes(meta.credit), `${lang}: creditul`);
    assert.ok(html.indexOf(meta.credit) > html.indexOf(tagAttr(imgs.at(-1), 'src')), `${lang}: creditul e sub galerie`);
  }
  assert.equal(RO['journalPage.photoOpen'].includes('se deschide poza mare'), true);
  assert.equal(new Set([...alts.ro, ...alts.en]).size, 16, 'alt-urile RO și EN sunt toate diferite');
  assert.equal(SHARE_PHOTOS('ro').credit, 'Fotografii: iuliansandu.ro');
  assert.equal(SHARE_PHOTOS('en').credit, 'Photos: iuliansandu.ro');
});

test('Jurnal: og:image = poza principală (URL absolut, JPEG, dimensiuni declarate, alt); la fel în BlogPosting.image', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const html = read(dir, PAGES[`article-${lang}`].file);
    const og = metaContent(html, 'og:image');
    assert.ok(og.startsWith(`${ORIGIN}/_astro/00-echipa-scena.`) && og.endsWith('.jpeg'), `${lang}: ${og}`);
    assert.equal(metaContent(html, 'twitter:image'), og);
    assert.equal(metaContent(html, 'og:image:width'), '1200');
    assert.equal(metaContent(html, 'og:image:height'), '800');
    assert.equal(metaContent(html, 'og:image:alt'), SHARE_PHOTOS(lang).imageAlt);
    const post = ldBlocks(html).find((b) => b['@type'] === 'BlogPosting');
    assert.deepEqual(post.image, [og]);
  }
  // Pagina-listă și celelalte pagini păstrează og:image-ul implicit.
  assert.equal(metaContent(read(dir, PAGES['list-ro'].file), 'og:image'), `${ORIGIN}/og-image.jpg`);
});

test('Jurnal: cardul din listă are poza principală mică (3:2, eager fiind primul card, dimensiuni), decorativă (alt gol, link ascuns)', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const html = read(dir, PAGES[`list-${lang}`].file);
    const imgs = imgTags(html).filter((t) => (tagAttr(t, 'src') ?? '').includes('00-echipa-scena'));
    assert.equal(imgs.length, 1, lang);
    assert.equal(tagAttr(imgs[0], 'loading'), 'eager');
    assert.equal(tagAttr(imgs[0], 'width'), '480');
    assert.equal(tagAttr(imgs[0], 'height'), '320');
    assert.ok(imgs[0].includes(' alt '), `${lang}: atributul alt gol (decorativ) e prezent`);
    assert.equal(tagAttr(imgs[0], 'alt'), undefined);
    assert.ok(html.includes(`<a href="${PAGES[`article-${lang}`].path}" tabindex="-1" aria-hidden="true"`), `${lang}: link-ul pozei e ascuns cititoarelor de ecran`);
  }
});

test('Jurnal: og:type „article” pe articole, „website” pe liste', () => {
  const dir = openBuild();
  for (const [name, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    assert.equal(metaContent(html, 'og:type'), name.startsWith('article') ? 'article' : 'website', name);
  }
});

test('Jurnal: poza primului card din listă e eager, restul lazy', () => {
  const dir = openBuild();
  for (const lang of ['ro', 'en']) {
    const html = read(dir, PAGES[`list-${lang}`].file);
    const imgs = [...html.matchAll(/<img [^>]*>/g)].map((m) => m[0]).filter((i) => tagAttr(i, 'src')?.includes('/_astro/'));
    assert.ok(imgs.length >= 1, `${lang}: poza cardului`);
    imgs.forEach((img, i) => assert.equal(tagAttr(img, 'loading'), i === 0 ? 'eager' : 'lazy', `${lang}: poza ${i + 1}`));
  }
});

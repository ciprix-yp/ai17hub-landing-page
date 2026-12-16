// Linkurile externe din HTML-ul randat al unui articol (markdown -> HTML la build): se deschid în filă nouă, cu
// `rel="noopener noreferrer"` și textul ascuns „(se deschide într-o filă nouă)”, ca la celelalte linkuri externe ale site-ului.
// Pur, fără regex pe date: eticheta `<a …>` se parcurge caracter cu caracter, sărind valorile dintre ghilimele
// (un `>` într-un `title="a > b"` nu închide eticheta), cu atribute în orice scriere (`<A HREF>`, ghilimele simple, fără ghilimele).
import { t, type Lang } from './i18n.ts';

const SITE_HOSTS: ReadonlySet<string> = new Set(['ai17hub.ro', 'www.ai17hub.ro']);
const BASE = 'https://ai17hub.ro/';

/** `true` pentru http(s) către alt host decât al site-ului; `//host` (protocol-relative) e extern. */
export function isExternalHref(href: string): boolean {
  let url: URL;
  try {
    // Rezolvat față de site: căile relative și ancorele ajung pe host-ul site-ului, `//host` pe host-ul străin.
    url = new URL(href, BASE);
  } catch {
    return false;
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && !SITE_HOSTS.has(url.hostname);
}

const isSpace = (c: string | undefined): boolean => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';

/** Litere mici doar pentru ASCII (păstrează lungimea șirului, spre deosebire de `toLowerCase`). */
function asciiLower(s: string): string {
  let out = '';
  for (const c of s) out += c >= 'A' && c <= 'Z' ? String.fromCharCode(c.charCodeAt(0) + 32) : c;
  return out;
}

interface Attr {
  name: string;
  /** Valoarea fără ghilimele; `undefined` la atribute fără valoare. */
  value: string | undefined;
  /** Textul original al atributului, păstrat la rescriere. */
  raw: string;
}

interface OpenTag {
  attrs: Attr[];
  /** Indexul imediat după `>` care închide eticheta. */
  end: number;
}

/** Parcurge eticheta de deschidere care începe la `open` (`<a`); `null` dacă nu se închide. */
function parseOpenTag(html: string, open: number): OpenTag | null {
  let i = open + 2;
  const attrs: Attr[] = [];
  for (;;) {
    while (isSpace(html[i]) || html[i] === '/') i++;
    if (i >= html.length) return null;
    if (html[i] === '>') return { attrs, end: i + 1 };
    const start = i;
    while (i < html.length && !isSpace(html[i]) && html[i] !== '=' && html[i] !== '>' && html[i] !== '/') i++;
    const name = asciiLower(html.slice(start, i));
    let j = i;
    while (isSpace(html[j])) j++;
    if (html[j] !== '=') {
      attrs.push({ name, value: undefined, raw: html.slice(start, i) });
      continue;
    }
    j++;
    while (isSpace(html[j])) j++;
    const quote = html[j];
    let value: string;
    if (quote === '"' || quote === "'") {
      const close = html.indexOf(quote, j + 1);
      if (close === -1) return null;
      value = html.slice(j + 1, close);
      i = close + 1;
    } else {
      const valueStart = j;
      while (j < html.length && !isSpace(html[j]) && html[j] !== '>') j++;
      value = html.slice(valueStart, j);
      i = j;
    }
    attrs.push({ name, value, raw: html.slice(start, i) });
  }
}

const decodeAmp = (s: string): string => s.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

/** Indexul următorului `<a` urmat de spațiu sau `>`, în orice scriere a majusculelor; `-1` dacă nu mai e. */
function nextAnchor(lower: string, from: number): number {
  for (let i = lower.indexOf('<a', from); i !== -1; i = lower.indexOf('<a', i + 1)) {
    const next = lower[i + 2];
    if (isSpace(next) || next === '>') return i;
  }
  return -1;
}

/** Indexul următorului `</a` urmat de spațiu, `/` sau `>` (nu `</abbr>`, `</aside>`); `-1` dacă nu mai e. */
function nextClose(lower: string, from: number): number {
  for (let i = lower.indexOf('</a', from); i !== -1; i = lower.indexOf('</a', i + 1)) {
    const next = lower[i + 3];
    if (isSpace(next) || next === '/' || next === '>') return i;
  }
  return -1;
}

/**
 * Adaugă `target="_blank" rel="noopener noreferrer"` și textul ascuns la fiecare `<a href="https://…">` extern; un `target` sau
 * `rel` existent se înlocuiește (unul singur din fiecare). Linkurile interne, ancorele și `mailto:` rămân neschimbate.
 *
 * Limită cunoscută: scanerul tratează doar `<a>`. HTML brut scris de mână în corpul articolelor (de ex. un `<a` în valoarea
 * unui atribut `alt`) nu e suportat și nu e curățat aici; un `<a` neparcurgibil sau nepereche se lasă neschimbat și se trece mai departe.
 */
export function markExternalLinks(html: string, lang: Lang): string {
  const hint = `<span class="sr-only"> ${t(lang, 'events.opensNew')}</span>`;
  const lower = asciiLower(html);
  let out = '';
  let from = 0; // până unde s-a copiat în `out`
  let scan = 0; // de unde se caută următorul `<a` (avansează la fiecare pas)
  for (let open = nextAnchor(lower, scan); open !== -1; open = nextAnchor(lower, scan)) {
    const tag = parseOpenTag(html, open);
    const closeStart = tag === null ? -1 : nextClose(lower, tag.end);
    const closeEnd = closeStart === -1 ? -1 : html.indexOf('>', closeStart);
    if (tag === null || closeEnd === -1) {
      scan = open + 2; // sare peste acest `<a`, textul rămâne (se copiază la următorul link sau la final)
      continue;
    }
    const href = tag.attrs.find((a) => a.name === 'href')?.value;
    out += html.slice(from, open);
    if (href !== undefined && isExternalHref(decodeAmp(href.trim()))) {
      const kept = tag.attrs.filter((a) => a.name !== 'target' && a.name !== 'rel').map((a) => a.raw);
      out += `<a ${[...kept, 'target="_blank"', 'rel="noopener noreferrer"'].join(' ')}>${html.slice(tag.end, closeStart)}${hint}${html.slice(closeStart, closeEnd + 1)}`;
    } else {
      out += html.slice(open, closeEnd + 1);
    }
    from = closeEnd + 1;
    scan = from;
  }
  return out + html.slice(from);
}

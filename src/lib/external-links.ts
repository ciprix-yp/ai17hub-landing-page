// Linkurile externe din HTML-ul randat al unui articol (markdown -> HTML la build): se deschid în filă nouă, cu
// `rel="noopener noreferrer"` și textul ascuns „(se deschide într-o filă nouă)”, ca la celelalte linkuri externe ale site-ului.
// Pur, fără regex pe date: HTML-ul vine din procesorul de markdown al Astro (atribute între ghilimele duble).
import { t, type Lang } from './i18n.ts';

const SITE_HOSTS: ReadonlySet<string> = new Set(['ai17hub.ro', 'www.ai17hub.ro']);

/** `true` pentru http(s) către alt host decât al site-ului. */
export function isExternalHref(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false; // relativ sau ancoră
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && !SITE_HOSTS.has(url.hostname);
}

/** Valoarea atributului `name` dintr-o etichetă de deschidere (`<a href="…" …>`); `undefined` dacă lipsește. */
function attrValue(tag: string, name: string): string | undefined {
  const needle = ` ${name}="`;
  const start = tag.indexOf(needle);
  if (start === -1) return undefined;
  const from = start + needle.length;
  const end = tag.indexOf('"', from);
  return end === -1 ? undefined : tag.slice(from, end);
}

const decodeAmp = (s: string): string => s.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

/**
 * Adaugă `target="_blank" rel="noopener noreferrer"` și textul ascuns la fiecare `<a href="https://…">` extern.
 * Linkurile interne, ancorele și `mailto:` rămân neschimbate.
 */
export function markExternalLinks(html: string, lang: Lang): string {
  const hint = `<span class="sr-only"> ${t(lang, 'events.opensNew')}</span>`;
  let out = '';
  let from = 0;
  for (let open = html.indexOf('<a ', from); open !== -1; open = html.indexOf('<a ', from)) {
    const openEnd = html.indexOf('>', open);
    const close = openEnd === -1 ? -1 : html.indexOf('</a>', openEnd);
    if (close === -1) break;
    const tag = html.slice(open, openEnd + 1);
    const href = attrValue(tag, 'href');
    out += html.slice(from, open);
    if (href !== undefined && isExternalHref(decodeAmp(href))) {
      out += `${tag.slice(0, -1)} target="_blank" rel="noopener noreferrer">${html.slice(openEnd + 1, close)}${hint}</a>`;
    } else {
      out += html.slice(open, close + 4);
    }
    from = close + 4;
  }
  return out + html.slice(from);
}

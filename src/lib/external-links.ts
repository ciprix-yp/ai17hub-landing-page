// Ce e „link extern” pentru site: folosit de `rehype-external-links.js` (markdown -> target/rel, după sanitizare).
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

// Confirmarea trimisa vizitatorului dupa ce formularul a ajuns la echipa.
// Text FIX, fara niciun camp introdus de vizitator: acelasi continut pentru aceeasi limba, deci (a) nu poate fi
// folosit ca releu de spam si (b) cheia de idempotenta Resend ramane valida (acelasi corp => fara 409).
// Fara dependente: ruleaza in Pages Functions si in `node --test`.

/** Datele firmei: COPIE a valorilor din src/lib/firm.js (serverul nu importa build-ul site-ului);
 *  tests/lead-confirm.test.mjs pica daca difera. */
export const CONFIRM_FIRM = Object.freeze({
  denumire: 'MASSTUDIO SRL',
  sediu: 'Str. Theodor Burada nr. 38A, et. 2, Constanța, jud. Constanța, România',
  rc: 'J2017002488130',
  cui: 'RO37943819',
});

export const CONFIRM_REPLY_TO = 'office@ai17hub.ro';
export const CONFIRM_PHONE_LABEL = '+40 746 123 553';
const PHONE_DIGITS = '40746123553';

/** Antete anti-raspuns-automat (Resend le accepta in campul `headers`). */
export const CONFIRM_HEADERS = Object.freeze({
  'Auto-Submitted': 'auto-generated',
  'X-Auto-Response-Suppress': 'All',
});

// Mesajul precompletat WhatsApp: acelasi cu `whatsapp.message` din src/i18n/{ro,en}.json (test de egalitate).
const WA_MESSAGE = Object.freeze({
  ro: 'Bună! Sunt interesat/ă de AI17 HUB Constanța și aș vrea să aflu mai multe detalii despre proiect și posibilitățile de colaborare.',
  en: 'Hello! I’m interested in AI17 HUB in Constanța. I’d like to know more about the project and how we could work together.',
});

const COPY = Object.freeze({
  ro: {
    htmlLang: 'ro',
    subject: 'Îți mulțumim pentru mesaj – AI17 HUB',
    greeting: 'Bună,',
    thanks: 'Îți mulțumim că ne-ai scris! Am primit mesajul trimis prin formularul de pe ai17hub.ro.',
    reply: `Îți răspundem în cel mult 48 de ore, de la ${CONFIRM_REPLY_TO}. Dacă nu găsești mesajul nostru, verifică și folderul Spam.`,
    meanwhile: 'Până atunci ne găsești aici:',
    phone: 'Telefon',
    whatsapp: 'WhatsApp',
    whatsappText: 'Scrie-ne pe WhatsApp',
    site: 'Site',
    siteUrl: 'https://ai17hub.ro/',
    ignore: `Dacă nu tu ai completat formularul, ignoră acest mesaj sau scrie-ne la ${CONFIRM_REPLY_TO} și ștergem adresa.`,
    signature: 'Echipa AI17 HUB',
    seat: 'Sediu',
    registry: 'Nr. Reg. Com.',
    cui: 'CUI',
    policy: 'Politica de confidențialitate',
    policyUrl: 'https://ai17hub.ro/legal/confidentialitate/',
  },
  en: {
    htmlLang: 'en',
    subject: 'Thank you for your message – AI17 HUB',
    greeting: 'Hello,',
    thanks: 'Thank you for getting in touch! We received the message you sent through the form on ai17hub.ro.',
    reply: `We will reply within 48 hours at most, from ${CONFIRM_REPLY_TO}. If you can’t find our message, please check your spam folder too.`,
    meanwhile: 'Until then, you can reach us here:',
    phone: 'Phone',
    whatsapp: 'WhatsApp',
    whatsappText: 'Message us on WhatsApp',
    site: 'Website',
    siteUrl: 'https://ai17hub.ro/en/',
    ignore: `If you did not fill in the form, please ignore this message or write to us at ${CONFIRM_REPLY_TO} and we will delete your address.`,
    signature: 'The AI17 HUB team',
    seat: 'Registered office',
    registry: 'Trade Register no.',
    cui: 'Tax ID (CUI)',
    policy: 'Privacy policy',
    policyUrl: 'https://ai17hub.ro/en/legal/privacy/',
  },
});

// Culori din paleta, alese pentru contrast pe fundal deschis (verdele #00E676 din brand nu trece pe alb:
// linkurile folosesc o nuanta inchisa de verde, subliniata).
const INK = '#1C1C1C';
const MUTED = '#555555';
const LINK = '#006B34';
const PAGE_BG = '#F5F0E8';
const CARD_BG = '#FAF7F2';
export const CONFIRM_COLORS = Object.freeze({ INK, MUTED, LINK, PAGE_BG, CARD_BG });

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const waUrl = (lang) => `https://wa.me/${PHONE_DIGITS}?text=${encodeURIComponent(WA_MESSAGE[lang])}`;

/**
 * @param {'ro'|'en'} [lang] orice altceva decat 'en' => 'ro'
 * @returns {{ subject: string, text: string, html: string, headers: Record<string,string> }}
 */
export function buildConfirmEmail(lang = 'ro') {
  const c = COPY[lang === 'en' ? 'en' : 'ro'];
  const l = lang === 'en' ? 'en' : 'ro';
  const wa = waUrl(l);
  const tel = `tel:+${PHONE_DIGITS}`;
  const legal = `${CONFIRM_FIRM.denumire} · ${c.seat}: ${CONFIRM_FIRM.sediu} · ${c.registry}: ${CONFIRM_FIRM.rc} · ${c.cui}: ${CONFIRM_FIRM.cui}`;

  const text = [
    c.greeting,
    '',
    c.thanks,
    '',
    c.reply,
    '',
    c.meanwhile,
    `${c.phone}: ${CONFIRM_PHONE_LABEL}`,
    `${c.whatsapp}: ${wa}`,
    `${c.site}: ${c.siteUrl}`,
    '',
    c.ignore,
    '',
    c.signature,
    '',
    '--',
    legal,
    `${c.policy}: ${c.policyUrl}`,
  ].join('\n');

  const link = (href, label) =>
    `<a href="${esc(href)}" style="color:${LINK};text-decoration:underline;">${esc(label)}</a>`;
  const p = (s, extra = '') => `<p style="margin:0 0 16px 0;${extra}">${s}</p>`;
  const html = [
    '<!doctype html>',
    `<html lang="${c.htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(c.subject)}</title></head>`,
    `<body style="margin:0;padding:0;background:${PAGE_BG};">`,
    `<div style="background:${PAGE_BG};padding:24px 12px;">`,
    `<div style="max-width:560px;margin:0 auto;background:${CARD_BG};color:${INK};padding:28px 24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;">`,
    p(esc(c.greeting)),
    p(esc(c.thanks)),
    p(esc(c.reply)),
    p(esc(c.meanwhile), 'margin-bottom:8px;'),
    `<ul style="margin:0 0 16px 0;padding-left:20px;">`,
    `<li>${esc(c.phone)}: ${link(tel, CONFIRM_PHONE_LABEL)}</li>`,
    `<li>${esc(c.whatsapp)}: ${link(wa, c.whatsappText)}</li>`,
    `<li>${esc(c.site)}: ${link(c.siteUrl, c.siteUrl)}</li>`,
    '</ul>',
    p(esc(c.ignore)),
    p(esc(c.signature), 'font-weight:bold;'),
    `<hr style="border:0;border-top:1px solid #D9CFC1;margin:20px 0;">`,
    p(esc(legal), `font-size:13px;line-height:1.5;color:${MUTED};margin-bottom:8px;`),
    p(link(c.policyUrl, c.policy), `font-size:13px;color:${MUTED};margin-bottom:0;`),
    '</div></div></body></html>',
  ].join('\n');

  return { subject: c.subject, text, html, headers: { ...CONFIRM_HEADERS } };
}

/** SHA-256 hex (Web Crypto: Workers si Node). */
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Cheia de idempotenta pentru confirmarea fara D1: stabila pentru aceeasi casuta (dupa normalizarea de deduplicare
 * primita de la apelant), fara adresa in clar. Resend o pastreaza 24 h => cel mult o confirmare / 24 h / casuta.
 * Lungime: 13 + 64 = 77 (limita Resend: 256).
 */
export async function confirmIdempotencyKey(normalizedEmail) {
  return `lead-confirm-${await sha256Hex(normalizedEmail)}`;
}

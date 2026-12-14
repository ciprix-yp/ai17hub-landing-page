// Validare proprie inainte de salvare, pentru toate limbile (ro si en). Decap nu valideaza campurile obligatorii din limba
// non-implicita (issue decap-cms #5112) si nici `pattern` pe `description` (widget custom `ai-text`); aplica totusi `pattern`
// pe `slug` EN (widget string, valoare nevida), cu eroare inline. O pagina EN fara `description` s-ar salva si ar pica abia la
// build (zod).
//
// Mecanism: `CMS.registerEventListener({ name: 'preSave' })`. In Decap 3.21 (nucleul din decap-cms 3.18.0), `preSave` ruleaza
// in `backend.persistEntry` (decap-cms-core/src/backend.ts), inaintea oricarei scrieri; o exceptie opreste salvarea, atat la
// „Save” din editorial workflow (`persistUnpublishedEntry`), cat si la publicare directa (`persistEntry`). Mesajul exceptiei
// apare in notificarea „A eșuat persistarea intrării: <mesaj>”. `name` gol, ca mesajul sa nu primeasca prefixul „Error: ”.
//
// Regulile oglindesc `config.yml` (etichete, `pattern`) si schemele din src/lib/content-schemas.ts; tests/cms-validare.test.mjs
// verifica paritatea. Campurile optionale (`image`, `noindex`) nu apar aici.

// Datele limbii din obiectul JS al intrarii (`entry.toJS()`): RO in `data`, EN in `i18n.en.data`. Intoarce un Map (gol daca lipsesc).
const asMap = (data) => new Map(data !== null && typeof data === 'object' ? Object.entries(data) : []);
const LOCALES = [
  { label: 'RO', dataOf: (entry) => asMap(entry.data) },
  { label: 'EN', dataOf: (entry) => asMap(entry.i18n?.en?.data) },
];

const RULES = new Map([
  [
    'pages',
    [
      {
        name: 'slug',
        label: 'Adresa paginii (slug)',
        pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        patternMessage: 'Doar litere mici, cifre și cratimă între cuvinte, fără diacritice',
      },
      { name: 'title', label: 'Titlu' },
      { name: 'description', label: 'Descriere (SEO)', pattern: /^[\s\S]{1,300}$/, patternMessage: 'Între 1 și 300 de caractere' },
      { name: 'body', label: 'Conținut' },
    ],
  ],
]);

// Paginile Incubare si Spatii: doar `title` si `description` in ambele limbi (campuri de SEO, usor de uitat in EN).
// Restul (liste, id-uri, imagini, placeholder-e, paritate RO/EN) le verifica schema zod si validateContent, la build si in CI.
const PAGE_RULES = [
  { name: 'title', label: 'Titlul paginii (SEO)', pattern: /^[\s\S]{30,70}$/, patternMessage: 'Între 30 și 70 de caractere' },
  { name: 'description', label: 'Descrierea paginii (SEO)', pattern: /^[\s\S]{70,160}$/, patternMessage: 'Între 70 și 160 de caractere' },
];
RULES.set('incubation-page', PAGE_RULES);
RULES.set('spaces-page', PAGE_RULES);

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

/** Problemele unei intrari (lista de texte in romana; goala = valid). `entry` = obiect JS (`entry.toJS()` din Decap). */
function problemsOf(entry) {
  const rules = typeof entry?.collection === 'string' ? RULES.get(entry.collection) : undefined;
  if (rules === undefined) return [];
  const problems = [];
  for (const locale of LOCALES) {
    const data = locale.dataOf(entry);
    for (const rule of rules) {
      const raw = data.get(rule.name);
      const value = raw === undefined || raw === null ? '' : String(raw);
      if (value.trim() === '') {
        problems.push(`${rule.label} — ${locale.label}: câmp obligatoriu`);
      } else if (rule.pattern !== undefined && !rule.pattern.test(value)) {
        problems.push(`${rule.label} — ${locale.label}: ${lowerFirst(rule.patternMessage)}`);
      }
    }
  }
  return problems;
}

function preSave({ entry }) {
  const problems = problemsOf(typeof entry?.toJS === 'function' ? entry.toJS() : entry);
  if (problems.length === 0) return undefined; // fara valoare returnata, Decap pastreaza intrarea neschimbata
  const error = new Error(problems.join('; '));
  error.name = '';
  throw error;
}

// Daca mecanismul dispare la un upgrade Decap, editorul ramane functional, dar fara validare: eroarea trebuie sa fie vizibila.
try {
  window.CMS.registerEventListener({ name: 'preSave', handler: preSave });
} catch (error) {
  console.error('validare.js: nu s-a putut inregistra listenerul preSave; salvarea NU mai e validata pentru EN (vezi docs/cms.md).', error);
}

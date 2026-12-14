// Identificatorii randărilor și fotografiilor din `src/assets/renders/` care pot fi folosite în conținutul paginilor
// (numele fișierului fără extensie). Modul pur, fără `import.meta.glob`, ca schemele zod să se poată testa cu node --test.
//
// Lista exclude cele patru imagini cu „COMPANY NAME” în ele (`render-09`, `render-15`, `supanta-05`, `supanta-10`),
// la fel ca `src/lib/renders.ts`. `tests/render-ids.test.mjs` o compară cu fișierele din director și cu excluderile din `renders.ts`.

/** Imaginile excluse (rămân în repo, dar nu se afișează și nu se emit în build). */
export const EXCLUDED_RENDER_IDS = Object.freeze(['render-09', 'render-15', 'supanta-05', 'supanta-10']);

/** Imaginile folosibile în conținut, în ordine alfabetică. */
export const RENDER_IDS = Object.freeze([
  'hub-exterior',
  'mansarda-01',
  'mansarda-02',
  'mansarda-03',
  'parter-01',
  'parter-02',
  'parter-03',
  'render-01',
  'render-02',
  'render-03',
  'render-04',
  'render-05',
  'render-06',
  'render-07',
  'render-08',
  'render-10',
  'render-11',
  'render-12',
  'render-13',
  'render-14',
  'status-01',
  'status-02',
  'status-03',
  'status-04',
  'status-05',
  'status-06',
  'supanta-01',
  'supanta-02',
  'supanta-03',
  'supanta-04',
  'supanta-06',
  'supanta-07',
  'supanta-08',
  'supanta-09',
]);

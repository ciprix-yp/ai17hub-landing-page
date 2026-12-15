# Motion v1: sistemul comun de mișcare

Mișcarea site-ului e unitară: aceleași efecte pe Acasă, Evenimente, Incubare și Spații, prin atribute HTML citite de `src/lib/motion-system.ts` (un singur `<script>` în `BaseLayout`, compatibil cu CSP). Valorile numerice stau în obiectele `REVEAL` și `MOTION` din acel fișier; tabelul de mai jos le reproduce, iar `tests/motion-system.test.mjs` păzește potrivirea cu CSS-ul.

## Efectele

| Efect | Atribut | Unde se aplică | Durată / easing | Reduced-motion, pauză, fără JS, tipărire |
|---|---|---|---|---|
| Apariție standard | `data-reveal`, `data-reveal-stagger`, `data-reveal-item`, `data-reveal-y` | blocuri de conținut, liste de carduri | y 28 px, 0,65 s, `power3.out`, start `top 88%`, decalaj 0,08 s | vezi regulile comune de mai jos |
| E1 titluri din mască | `data-reveal-lines` (+ `data-reveal-eyebrow` pe eyebrow) | H2 de secțiune (nu H1) | titlul urcă 120 % dintr-o mască (două blocuri puse de JS în jurul copiilor h2-ului, desfăcute la final; fără bibliotecă de split), 0,9 s, `expo.out`, start `top 85%`; eyebrow y 12, 0,6 s, cu 0,1 s înaintea titlului | titlul rămâne text simplu, neînvelit; înălțimea nu se schimbă (nici cu `<br>` ascuns), nu rămâne `aria-label` |
| E2 linia infinită | `InfiniteLine` cu `sync` (sub titlu); `hero` (în hero, doar CSS) | sub fiecare titlu E1; sub H1 | linia sincronizată pornește la 0,35 s după începerea titlului, 1,1 s; linia din hero: delay 0,5 s, 1,1 s, din CSS | linia apare desenată |
| E3 imagini | `data-reveal-media` pe cadru, `data-reveal-caption` pe legendă | imagini non-eager (`MediaFigure`, fotografiile din arhivă) | cadrul: clip-path de sus în jos, 1,1 s; imaginea: scale 1,14 la 1, 1,6 s; legenda după 0,3 s (y 8, 0,5 s); start `top 88%` | imagine întreagă, legendă vizibilă |
| E4 rânduri | `data-reveal-preset="rows"` pe containerul stagger | rânduri de tabel și de liste | y 16, 0,55 s, decalaj 0,06 s | rânduri vizibile |
| E5 banda de cifre | `data-reveal-preset="facts"`; `data-reveal-hairline` pe linia fină | `FactsBand`, `StatsBar` | y 28, 0,8 s, decalaj 0,12 s; hairline scaleX 0 la 1, 1,0 s | cifre vizibile, hairline desenat |
| E6 parallax hero | `data-parallax` pe cadrul imaginii hero | doar hero-ul paginilor `PageHero` | scale static 1,1, deplasare până la 8 % (4 % sub 640 px), `scrub` 0,6 | fără deplasare, imaginea rămâne normală |
| E8 linie de progres | `data-reveal-grow` (opțional `="secunde"`) | linia timeline-ului din `Timeline1906` (`#timeline-progress`) | scaleX 0 la 1 din stânga, 1,8 s, `power2.inOut`, start `top 75%` pe părintele liniei (`MOTION.grow`), o singură dată | linia apare desenată (scaleX 1); pauza o termină pe loc |
| E7 bara de ancore | `data-anchor-bar` | bara de ancore a paginilor lungi | indicatorul alunecă 0,45 s; secțiunea e activă după ce trece peste `top 30%` | `aria-current` doar din JS; linkurile funcționează oricum |

## Reguli comune de degradare

- Starea ascunsă (`opacity: 0`, clip-path) există în CSS doar sub `html.js-motion`, clasă pusă de script după ce GSAP s-a încărcat, doar pe ecran și fără `prefers-reduced-motion`.
- Fără JS, la tipărire, cu reduced-motion sau dacă scriptul nu rulează: tot conținutul e vizibil, titlurile sunt text simplu, liniile sunt desenate.
- Pauza globală: vezi secțiunea „Pauza” de mai jos.
- Secțiunile migrate: `WhatIsAI17` (antet E1 + linie sincronizată; paragrafele în cascadă; citatul cu linia-decor ca un singur bloc `data-reveal`), `MassStudio` (paragraful și linkul în cascadă, galeria un bloc `data-reveal`, fără `data-reveal-media`, ca să nu se atingă rotatorul din `BaseLayout`), `Timeline1906` (timeline-ul și citatul `data-reveal`, linia de progres `data-reveal-grow`; fără JS, la tipărire și cu reduced-motion linia e desenată).
- `Spaces` și `JournalSection` (T1b): antetul E1 neschimbat; paragraful de intro, blocul de conținut și CTA-ul au fiecare `data-reveal data-reveal-y="24"` (valorile vechi, păstrate exact). La `Spaces` blocul de conținut e învelișul exterior al taburilor și panourilor, la `JournalSection` cadrul slideshow-ului 16/9: `opacity`/`display` ale panourilor, taburilor și slide-urilor sunt setate de scripturile lor, deci acele elemente nu primesc `data-reveal*` (un element = un singur mecanism).
- Elementele deja în viewport la încărcare (sau deasupra lui) rămân vizibile, fără animație: nimic nu dispare ca să reapară.

## Pauza

Decizia: butonul de pauză (`#motion-toggle`, `MotionToggle.astro`) și `prefers-reduced-motion` opresc toată mișcarea automată. Starea stă în `src/lib/motion-pause.js` (`isPaused`, `onMotionPause`, clasa `html.motion-paused`); nu se păstrează la reîncărcare. Cu pauza, aparițiile și numărătorile în curs ajung instant la starea finală (nu rămân la jumătate), iar rotatoarele și slideshow-urile îngheață pe loc, fără să-și piardă poziția.

Mișcările automate de pe Acasă (`/` și `/en/`):

| Mișcare | Fișier | La pauză |
|---|---|---|
| Apariții `data-reveal*`, titluri E1, linii sincronizate, imagini E3, rânduri E4, cifre E5, linia de progres E8 | `src/lib/motion-system.ts` | cele în curs ajung instant la final, cele viitoare apar direct întregi |
| Parallax hero (`data-parallax`, doar pe `PageHero`) | `src/lib/motion-system.ts` | oprit, imaginea revine la poziția de repaus |
| Intrarea textului din hero (`.hero-enter`, CSS, sub 3 s, o singură rulare) | `HeroSlideshow.astro` | exclusă din regula de pauză, ca să nu rămână text invizibil; se termină singură |
| Indicatorul „derulează” din hero (`scrollPulse`, CSS infinit) | `HeroSlideshow.astro`, regula din `global.css` | `animation-play-state: paused` |
| Slideshow-ul din hero (timeline GSAP, Ken Burns + crossfade) | `HeroSlideshow.astro`, `src/lib/hero-slideshow.js` | timeline-ul se oprește unde e (`createSlideGate`) |
| Linia infinită din hero (`lineDraw`, CSS) și celelalte linii (tranziție la IntersectionObserver) | `InfiniteLine.astro` | animația și tranziția se anulează, linia apare desenată |
| Contoarele din `StatsBar` (numărătoare rAF, pornită la IntersectionObserver 60 %) | `StatsBar.astro` | numărătoarea în curs sare la valoarea finală; dacă pauza e activă la sosire, rămâne direct valoarea finală. Cu reduced-motion sau fără JS valoarea finală e deja în HTML |
| Rotatorul de imagini randate (`data-dynamic-img`, 2,8 s între tranziții) | `BaseLayout.astro` | nu mai programează tick-uri; tranziția în curs se termină pe loc; la reluare repornește după 0,8 s |
| Rotatorul de etaje din Spații (3,8 s) | `Spaces.astro`, `src/lib/floor-rotator.js` | ceasul se oprește, indexul se păstrează |
| Slideshow-ul din Jurnal (2,2 s, slide-uri și puncte) | `JournalSection.astro` | `setInterval` oprit, indexul se păstrează |
| Fade-urile rotatoarelor de mai sus (`transition` inline pe `[data-dynamic-img]`, `.floor-slide`, `.journal-slide`, `.journal-dot`) | `global.css` (`html.motion-paused`) | `transition: none !important`: o tranziție în curs sare la valoarea finală |

În afara pauzei rămân interacțiunile utilizatorului, care nu sunt mișcare automată: click pe tab (Spații), hover și focus, tranziția de afișare/ascundere a `NavBar` și a butonului WhatsApp la derulare, liniile din `NavBar` la derulare, scroll-ul Lenis și ancorele. Ele se opresc doar cât timp utilizatorul nu face nimic.

Testul `tests/motion-browser.mjs` (grupul `i`) dovedește pauza în Chromium (RO și EN, 390 și 1440 px): `i1` apasă pauza la mijlocul paginii, `i2` în mijlocul unui crossfade din hero, `i3` în mijlocul unei apariții, `i4` în mijlocul unei numărători de contor sau cu pauza activă înainte de sosire. Fiecare eșantionează la t0 și după 7 s opacity, transform, `stroke-dashoffset`, `clip-path`, `src`/`currentSrc` și textul contoarelor pentru tot ce e în viewport și pentru rotatoare, cere stare identică și zero animații Web Animations în rulare (fără `.hero-enter`); `i1` reia apoi mișcarea și cere schimbarea stării, ca testul să nu treacă degeaba.

## Cum adaugi un efect pe o pagină nouă

- Titlu de secțiune: folosește `src/components/page/SectionHeading.astro` (eyebrow + H2 cu `data-reveal-lines` + `InfiniteLine sync` în același bloc). Dacă markup-ul e propriu, pune cele trei atribute în același părinte direct al H2.
- Imagine: `MediaFigure` (pune singur `data-reveal-media`). Pentru o imagine proprie, un wrapper cu `overflow-hidden` și `data-reveal-media`, imaginea prin `astro:assets`, `loading="lazy"`.
- Listă sau tabel: `data-reveal-stagger` pe container, plus `data-reveal-preset="rows"` pentru rânduri; `facts` pentru o bandă de cifre.
- Hero: H1 și imaginea de hero nu primesc niciun `data-reveal*`; intră prin `page-enter` (CSS), imaginea poate avea `data-parallax`.

## Reguli

1. LCP și CLS: nimic din primul ecran nu pornește ascuns; imaginea eager nu primește `data-reveal-media`; masca titlurilor nu schimbă înălțimea (verificat în test). CLS sub 0,02 la 390 și 1440 px.
2. Un element are un singur mecanism. Un titlu cu `data-reveal-lines` nu are `data-reveal` și nu stă în același element cu o clasă locală `.reveal-*`; wrapperul lui nu e animat de un tween local. Pe Acasă nu mai există clase locale `.reveal-*`; orice componentă nouă folosește atributele sistemului comun.
3. Nimic nu e ascuns fără fallback: orice stare ascunsă vine din CSS sub `html.js-motion`.
4. Formularele (câmpuri, butoane) nu primesc nicio animație; titlul lor poate primi E1.
5. Valori noi: întâi în `MOTION`, apoi atributul; textele vin din i18n.

## Teste

- Contract pe sursă (rapide, intră în `node --test tests/*.test.mjs`): `tests/motion-system.test.mjs`, `tests/motion-media-contract.test.mjs`, `tests/motion-parallax-anchors-contract.test.mjs`, `tests/motion-home-events-contract.test.mjs`.
- Browser real: `tests/motion-browser.mjs` (Chrome/Chromium prin CDP; nu are sufixul `.test.mjs`). Cere un build cu paginile ciornă pentru Incubare și Spații:

```
AI17_DRAFT_PAGES=1 pnpm build
AI17_DIST=dist node --test tests/motion-browser.mjs
```

Durează peste 2 minute: rulează-l în fundal (`nohup ... > log 2>&1 &`) și citește logul. Fără `AI17_DRAFT_PAGES=1` testele pentru paginile ciornă sunt sărite, iar Acasă și Evenimente rămân verificate.

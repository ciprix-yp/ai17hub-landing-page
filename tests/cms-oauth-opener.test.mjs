// Regresie (QA independent): pagina de succes a callback-ului OAuth ruleaza intr-un popup care vine de la github.com
// (fara COOP). Un `Cross-Origin-Opener-Policy: same-origin-allow-popups` pe raspunsul callback-ului schimba grupul de
// browsing contexts al popup-ului si `window.opener` devine null: scriptul din pagina iese fara sa trimita tokenul,
// iar autentificarea in editor nu se termina niciodata. Verificat in Chrome real (popup deschis din /admin/, redirect
// prin github.com, apoi /api/cms/callback): cu COOP lipsa sau `unsafe-none` popup-ul se inchide si Decap primeste
// tokenul; cu `same-origin-allow-popups` opener-ul e null si popup-ul ramane deschis.
// `todo`: pica pana la remediere (garzile existente din cms-oauth.test.mjs afirma azi valoarea gresita, linia cu
// 'same-origin-allow-popups' pe pagina de succes, si trebuie schimbate odata cu codul).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAuth, handleCallback } from '../server/cms-oauth.js';

const ORIGIN = 'https://cms-sandbox.ai17hub-landing-page.pages.dev';
const ENV = { PUBLIC_SITE_STAGE: 'preview', GITHUB_OAUTH_CLIENT_ID: 'id', GITHUB_OAUTH_CLIENT_SECRET: 'secret-value' };
const TOKEN = 'faketoken_abcdefghijklmnopqrstuvwxyz0123456789';

test(
  'callback (succes): fara COOP care rupe window.opener (absent sau unsafe-none)',
  { todo: 'COOP same-origin-allow-popups pe callback taie opener-ul popup-ului venit de la github.com' },
  async () => {
    const auth = await handleAuth(new Request(`${ORIGIN}/api/cms/auth?provider=github`), ENV);
    const state = new URL(auth.headers.get('Location')).searchParams.get('state');
    const cookie = auth.headers.get('Set-Cookie').split(';')[0];
    const response = await handleCallback(
      new Request(`${ORIGIN}/api/cms/callback?code=abc&state=${state}`, { headers: { Cookie: cookie } }),
      ENV,
      { fetch: async () => new Response(JSON.stringify({ access_token: TOKEN }), { status: 200 }) },
    );
    assert.equal(response.status, 200);
    const coop = response.headers.get('Cross-Origin-Opener-Policy');
    assert.ok(coop === null || coop === 'unsafe-none', `COOP pe pagina de succes: ${coop}`);
  },
);

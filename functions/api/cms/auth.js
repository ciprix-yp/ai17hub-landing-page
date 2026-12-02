// GET /api/cms/auth: inceputul fluxului OAuth (GitHub App) pentru Decap CMS. Doar pe originea sandbox, cu credentiale OAuth; logica in server/cms-oauth.js.
// JS pur ESM: in functions/ nu stau fisiere .ts.
import { handleAuth } from '../../../server/cms-oauth.js';

export const onRequest = (context) => handleAuth(context.request, context.env);

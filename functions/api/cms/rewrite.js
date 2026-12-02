// POST /api/cms/rewrite: STUB pentru widgetul „Rescrie (AI)”; nicio cerere externa. Doar pe originea sandbox, cu credentiale OAuth.
import { handleRewrite } from '../../../server/cms-oauth.js';

export const onRequest = (context) => handleRewrite(context.request, context.env);

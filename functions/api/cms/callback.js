// GET /api/cms/callback: sfarsitul fluxului OAuth (schimb de cod, livrare token la Decap prin postMessage). Doar pe originea sandbox, cu credentiale OAuth.
import { handleCallback } from '../../../server/cms-oauth.js';

export const onRequest = (context) => handleCallback(context.request, context.env);

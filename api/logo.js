// Vercel function: GET /api/logo?domain=&name=
import { handleLogo } from '../src/logo.js';

export default async function handler(req, res) {
  await handleLogo(res, new URL(req.url, 'http://localhost').searchParams);
}

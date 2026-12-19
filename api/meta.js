// Vercel function: GET /api/meta
import { getMeta } from '../src/handlers.js';

export default function handler(req, res) {
  res.statusCode = 200;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify({ data: getMeta() }));
}

// Cloudflare Pages Function: everything under /api/treasure/*
//   public game endpoints  -> _lib/treasure/public.js
//   /api/treasure/admin/*  -> _lib/treasure/admin.js  (Supabase login + user_roles admin required)
import { handlePublic } from '../../_lib/treasure/public.js';
import { handleAdmin } from '../../_lib/treasure/admin.js';
import { json } from '../../_lib/treasure/util.js';

export async function onRequest(context) {
  const { request, env } = context;
  try {
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\/api\/treasure\/?/, '').replace(/\/+$/, '');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, POST, PUT, OPTIONS' } });      // no CORS headers on purpose: same-origin only
    if (route === 'admin' || route.startsWith('admin/')) return await handleAdmin(env, request, route.slice(6).replace(/^\//, ''), url);
    return await handlePublic(env, request, route, url);
  } catch (e) {
    const status = e && e.status && e.status < 600 ? e.status : 500;
    if (status >= 500) console.error('[treasure]', (e && (e.log || e.message)) || 'error');
    return json({ error: (e && e.public) || (status >= 500 ? 'Something went wrong' : 'Request failed'), code: e && e.code }, status, e && e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : undefined);
  }
}

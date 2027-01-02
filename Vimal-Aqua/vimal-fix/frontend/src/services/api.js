// Single API client. Access token lives in memory only; the refresh token is an httpOnly cookie the browser sends itself.
let accessToken = null;
let refreshing = null;
let onAuthLost = () => {};

export const setAccessToken = (t) => { accessToken = t; };
export const setAuthLostHandler = (fn) => { onAuthLost = fn; };

export class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}

async function rawFetch(path, { method = 'GET', body, form, headers = {} } = {}) {
  const h = { ...headers };
  if (accessToken) h.Authorization = `Bearer ${accessToken}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  return fetch(`/api/v1${path}`, { method, headers: h, body: payload, credentials: 'same-origin' });
}

export async function refreshSession() {
  if (!refreshing) {
    refreshing = fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin' })
      .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) return null; setAccessToken(j.data.accessToken); return j.data; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function api(path, opts = {}) {
  let res = await rawFetch(path, opts);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const s = await refreshSession();
    if (!s) { onAuthLost(); throw new ApiError(401, 'UNAUTHORIZED', 'Your session has expired. Sign in again.'); }
    res = await rawFetch(path, opts);
  }
  if (opts.raw) return res;
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.success === false) {
    const e = (json && json.error) || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`, e.details);
  }
  return json.data;
}

export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body: body ?? {} });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });
export const upload = (p, form, method = 'POST') => api(p, { method, form });

// Authenticated file download (the API requires a bearer token, so a plain link cannot be used).
export async function download(path, filename) {
  const res = await api(path, { raw: true });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new ApiError(res.status, 'DOWNLOAD', (j.error && j.error.message) || 'Download failed'); }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

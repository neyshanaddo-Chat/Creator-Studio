/** Thin API client. All AI calls go through the server; no keys ever live in the browser. */
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.action = body?.error?.action;
  }
}

async function request(method, path, { body, raw, contentType } = {}) {
  const headers = { 'X-CS-Client': '1' };
  let payload;
  if (raw !== undefined) { payload = raw; headers['Content-Type'] = contentType ?? 'application/octet-stream'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, { error: { message: 'Cannot reach the server. Check your connection and try again.' } });
  }
  const isJson = (res.headers.get('content-type') ?? '').includes('json');
  const data = isJson ? await res.json() : await res.blob();
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth')) window.dispatchEvent(new Event('cs:unauthorized'));
    throw new ApiError(res.status, isJson ? data : null);
  }
  return data;
}

const qs = (o = {}) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  get: (p, q) => request('GET', p + qs(q)),
  post: (p, body) => request('POST', p, { body }),
  patch: (p, body) => request('PATCH', p, { body }),
  put: (p, body) => request('PUT', p, { body }),
  del: (p) => request('DELETE', p),
  upload: (p, file, q) => request('POST', p + qs(q), { raw: file }),
  qs,
};

/** Polls a generation until it leaves pending/processing. */
export async function pollGeneration(id, onUpdate, { intervalMs = 1500, maxMs = 10 * 60_000 } = {}) {
  const start = Date.now();
  for (;;) {
    const g = await api.get(`/generations/${id}`);
    onUpdate?.(g);
    if (!['pending', 'processing'].includes(g.status)) return g;
    if (Date.now() - start > maxMs) return g;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** Converts an image blob to another raster format in the browser (for exports). */
export async function convertImage(blob, mime, quality = 0.92) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (mime === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Conversion failed'))), mime, quality));
}

export function downloadUrl(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
export const fmtBytes = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

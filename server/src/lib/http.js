import { AppError } from './util.js';

export const SESSION_COOKIE = 'cs_session';

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(token, expires, secure) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expires).toUTCString()}${secure ? '; Secure' : ''}`;
}
export const clearCookie = (secure) => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure ? '; Secure' : ''}`;

/** Security headers for every response. */
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; frame-src 'self' blob:; object-src 'none'; base-uri 'self'");
  next();
}

/**
 * CSRF protection: state-changing API calls must carry a custom header, which browsers
 * do not send cross-site without a CORS preflight (and this API does not enable CORS).
 */
export function requireClientHeader(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-CS-Client') !== '1') return next(new AppError(403, 'csrf', 'Request blocked: missing client header.'));
  next();
}

/** In-memory fixed-window rate limiter keyed by user or IP. */
export function rateLimit({ windowMs, max, key = (req) => req.user?.id ?? req.ip, message = 'Too many requests. Please slow down.' }) {
  const hits = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (v.reset < t) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const t = Date.now();
    let h = hits.get(k);
    if (!h || h.reset < t) { h = { n: 0, reset: t + windowMs }; hits.set(k, h); }
    h.n++;
    res.setHeader('RateLimit-Remaining', Math.max(0, max - h.n));
    if (h.n > max) {
      res.setHeader('Retry-After', Math.ceil((h.reset - t) / 1000));
      return next(new AppError(429, 'rate_limited', message));
    }
    next();
  };
}

/** Wraps async route handlers so rejected promises reach the error handler. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(log) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err?.type === 'entity.too.large') err = new AppError(413, 'too_large', 'The upload is larger than the server allows.');
    if (err?.type === 'entity.parse.failed') err = new AppError(400, 'invalid_json', 'The request body is not valid JSON.');
    if (err instanceof AppError || (err?.status && err?.code && err.message)) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.extra ?? {}) } });
    }
    log('error', `${req.method} ${req.path}`, err);
    res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong on the server. The error has been logged.' } });
  };
}

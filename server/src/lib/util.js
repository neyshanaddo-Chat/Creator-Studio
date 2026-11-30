import { randomUUID } from 'node:crypto';

export const now = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;

export function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

/** Errors that are safe to show to the user. */
export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const notFound = (what = 'Item') => new AppError(404, 'not_found', `${what} not found.`);
export const badRequest = (message, extra) => new AppError(400, 'invalid_request', message, extra);

/** Minimal schema validation for request bodies. */
export function validate(body, spec) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('Request body must be a JSON object.');
  const out = {};
  for (const [key, rule] of Object.entries(spec)) {
    const v = body[key];
    if (v === undefined || v === null) {
      if (rule.required) throw badRequest(`"${key}" is required.`);
      continue;
    }
    switch (rule.type) {
      case 'string':
        if (typeof v !== 'string') throw badRequest(`"${key}" must be text.`);
        if (rule.min && v.trim().length < rule.min) throw badRequest(`"${key}" must be at least ${rule.min} characters.`);
        if (v.length > (rule.max ?? 5000)) throw badRequest(`"${key}" is too long (max ${rule.max ?? 5000}).`);
        if (rule.enum && !rule.enum.includes(v)) throw badRequest(`"${key}" must be one of: ${rule.enum.join(', ')}.`);
        out[key] = rule.trim === false ? v : v.trim();
        break;
      case 'boolean':
        if (typeof v !== 'boolean') throw badRequest(`"${key}" must be true or false.`);
        out[key] = v;
        break;
      case 'number':
        if (typeof v !== 'number' || !Number.isFinite(v)) throw badRequest(`"${key}" must be a number.`);
        if (rule.min !== undefined && v < rule.min) throw badRequest(`"${key}" must be at least ${rule.min}.`);
        if (rule.max !== undefined && v > rule.max) throw badRequest(`"${key}" must be at most ${rule.max}.`);
        out[key] = v;
        break;
      case 'array':
        if (!Array.isArray(v)) throw badRequest(`"${key}" must be a list.`);
        if (v.length > (rule.max ?? 200)) throw badRequest(`"${key}" has too many items.`);
        if (rule.of === 'string' && v.some((x) => typeof x !== 'string' || x.length > 200)) throw badRequest(`"${key}" must be a list of short text values.`);
        out[key] = v;
        break;
      case 'object':
        if (typeof v !== 'object' || Array.isArray(v)) throw badRequest(`"${key}" must be an object.`);
        if (JSON.stringify(v).length > (rule.maxBytes ?? 100_000)) throw badRequest(`"${key}" is too large.`);
        out[key] = v;
        break;
      default:
        out[key] = v;
    }
  }
  return out;
}

export const HEX = /^#[0-9a-fA-F]{6}$/;

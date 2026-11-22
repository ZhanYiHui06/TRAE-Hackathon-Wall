import crypto from 'node:crypto';

export class ApiError extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {number} status @param {string} code @param {string} message */
export const fail = (status, code, message) => new ApiError(status, code, message);

/** URL-safe random string of exactly `len` chars. */
export function randomId(len = 10) {
  return crypto.randomBytes(Math.ceil((len * 3) / 4) + 1).toString('base64url').slice(0, len);
}
export const newId = () => randomId(10);
export const newToken = (/** @type {'p'|'j'|'a'} */ prefix) => `${prefix}_${randomId(24)}`;

/** Timing-safe string equality (hashes first so lengths match). */
export function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Trim + length-check a string field.
 * @param {unknown} v @param {string} label @param {number} max
 * @param {{ required?: boolean }} [opts]
 */
export function str(v, label, max, opts = {}) {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  if (opts.required && !s) throw fail(400, 'BAD_REQUEST', `请填写${label}`);
  if ([...s].length > max) throw fail(400, 'BAD_REQUEST', `${label}不能超过 ${max} 个字`);
  return s;
}

/** @param {unknown} v */
export function skillsList(v) {
  if (v == null) return [];
  if (!Array.isArray(v)) throw fail(400, 'BAD_REQUEST', '擅长点格式不正确');
  const out = [];
  for (const item of v) {
    const s = str(item, '单个擅长点', 12);
    if (s && !out.includes(s)) out.push(s);
  }
  if (out.length > 5) throw fail(400, 'BAD_REQUEST', '擅长点最多 5 个');
  return out;
}

/** @param {unknown} v */
export function demoUrl(v) {
  const s = str(v, 'Demo 链接', 300);
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { throw fail(400, 'BAD_REQUEST', 'Demo 链接必须以 http:// 或 https:// 开头'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail(400, 'BAD_REQUEST', 'Demo 链接必须以 http:// 或 https:// 开头');
  return s;
}

/** Detect image type by magic bytes. @param {Buffer} buf @returns {'jpg'|'png'|'webp'|null} */
export function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export const round1 = (n) => Math.round(n * 10) / 10;
export const round2 = (n) => Math.round(n * 100) / 100;

/** @param {any[][]} rows */
export function toCsv(rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

/** Tiny TTL cache, cleared wholesale on any mutation. */
export function createCache(ttlMs = 1000) {
  /** @type {Map<string, { v: any, exp: number }>} */
  const m = new Map();
  return {
    get(key, compute) {
      const now = Date.now();
      const hit = m.get(key);
      if (hit && hit.exp > now) return hit.v;
      const v = compute();
      m.set(key, { v, exp: now + ttlMs });
      return v;
    },
    clear() { m.clear(); },
  };
}

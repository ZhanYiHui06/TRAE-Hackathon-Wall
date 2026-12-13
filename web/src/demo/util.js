// Browser port of server/src/util.js (same behaviour, Web Crypto instead of node:crypto).
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const fail = (status, code, message) => new ApiError(status, code, message);

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function randomId(len = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const b of bytes) s += ALPHA[b & 63];
  return s;
}
export const newId = () => randomId(10);
export const newToken = (prefix) => `${prefix}_${randomId(24)}`;
export const safeEqual = (a, b) => String(a) === String(b);

export function str(v, label, max, opts = {}) {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  if (opts.required && !s) throw fail(400, 'BAD_REQUEST', `请填写${label}`);
  if ([...s].length > max) throw fail(400, 'BAD_REQUEST', `${label}不能超过 ${max} 个字`);
  return s;
}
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
export function demoUrl(v) {
  const s = str(v, 'Demo 链接', 300);
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { throw fail(400, 'BAD_REQUEST', 'Demo 链接必须以 http:// 或 https:// 开头'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail(400, 'BAD_REQUEST', 'Demo 链接必须以 http:// 或 https:// 开头');
  return s;
}
export const round1 = (n) => Math.round(n * 10) / 10;
export const round2 = (n) => Math.round(n * 100) / 100;
export function toCsv(rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

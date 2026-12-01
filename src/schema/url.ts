import type { LinkRule } from './types';

const CONTROL = /[\0-\x1f\x7f-\x9f]/;
const AUTHORITY = /^https?:\/\/[^/?#]/i;
const SPACE_OR_BACKSLASH = /[\s\\]/;
const IPV4 = /^\d+(?:\.\d+){3}$/;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_DATA_URL = 7_000_000;

// Raw authority check first: WHATWG parsing turns `https:/evil.com` and `https:///x` into a different host.
function absoluteHttp(v: string): boolean {
  if (!AUTHORITY.test(v)) return false;
  try {
    const u = new URL(v);
    return !u.username && !u.password;
  } catch {
    return false;
  }
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const clean = (value: unknown): string | null => {
  const v = trimmed(value);
  return v && !CONTROL.test(v) && !SPACE_OR_BACKSLASH.test(v) ? v : null;
};

export function linkHref(value: unknown, rule: LinkRule): string | null {
  const v = clean(value);
  if (!v) return null;
  let url: URL | undefined;
  try {
    url = new URL(v);
  } catch {
    // not absolute: only an explicit relative form can still pass
  }
  if (url) {
    if (!rule.protocols.includes(url.protocol)) return null;
    return url.protocol.startsWith('http') && !absoluteHttp(v) ? null : v;
  }
  return rule.relative && /^(?:\/(?!\/)|#|\?)/.test(v) ? v : null;
}

// What a typed or pasted link text becomes: kept, a mailto: address, or a bare domain on https.
// The address regex excludes dots from its labels so a long dotted input cannot backtrack.
export function linkInput(value: unknown, rule: LinkRule): string | null {
  const v = trimmed(value);
  const direct = linkHref(v, rule);
  if (direct || !v) return direct;
  if (/^[^\s@/:?#]+@[^\s@/:?#.]+(?:\.[^\s@/:?#.]+)+$/.test(v)) {
    return IPV4.test(v.slice(v.indexOf('@') + 1)) ? null : linkHref(`mailto:${v}`, rule);
  }
  const host = v.split(/[/?#:]/, 1)[0] ?? '';
  return host.includes('.') && !IPV4.test(host) ? linkHref(`https://${v}`, rule) : null;
}

// Decoded once; a leftover % means double encoding. Empty, `.` and `..` segments are traversal.
function safePath(path: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return false;
  }
  if (CONTROL.test(decoded) || /[%?#\\]/.test(decoded)) return false;
  return decoded.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

function srcForm(value: unknown, dataUrls: boolean, key: boolean): string | null {
  const v = trimmed(value);
  if (!v || CONTROL.test(v)) return null;
  if (/^data:/i.test(v)) return dataUrls && v.length <= MAX_DATA_URL && DATA_IMAGE.test(v) ? v : null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return !SPACE_OR_BACKSLASH.test(v) && absoluteHttp(v) ? v : null;
  if (v.startsWith('/')) return safePath(v.slice(1)) ? v : null;
  return key && !v.includes(':') && safePath(v) ? v : null;
}

/** Stored image src: opaque key, root-relative path, http(s) URL, or an opt-in data URL. */
export const imageSrc = (value: unknown, dataUrls = false) => srcForm(value, dataUrls, true);

/** What a host resolveSrc may return: the stored forms minus opaque keys. */
export const resolvedSrc = (value: unknown, dataUrls = false) => srcForm(value, dataUrls, false);

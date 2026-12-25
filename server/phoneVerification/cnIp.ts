import cnIpv4DeltaRanges from './cnIpv4Ranges.json';

let cachedStarts: Uint32Array | null = null;
let cachedEnds: Uint32Array | null = null;

function ensureRanges(): { starts: Uint32Array; ends: Uint32Array } {
  if (cachedStarts && cachedEnds) {
    return { starts: cachedStarts, ends: cachedEnds };
  }
  const flat = cnIpv4DeltaRanges as number[];
  const count = Math.floor(flat.length / 2);
  const starts = new Uint32Array(count);
  const ends = new Uint32Array(count);
  let prevEnd = 0;
  for (let i = 0; i < count; i++) {
    const start = prevEnd + flat[i * 2];
    const end = start + flat[i * 2 + 1];
    starts[i] = start >>> 0;
    ends[i] = end >>> 0;
    prevEnd = end;
  }
  cachedStarts = starts;
  cachedEnds = ends;
  return { starts, ends };
}

export function parseIpv4ToUint32(rawIp: string | null | undefined): number | null {
  if (!rawIp) return null;
  let candidate = rawIp.trim().toLowerCase();
  if (candidate.startsWith('::ffff:')) {
    candidate = candidate.slice(7);
  }
  const parts = candidate.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

export function isChinaMainlandIp(rawIp: string | null | undefined): boolean {
  const ipInt = parseIpv4ToUint32(rawIp);
  if (ipInt === null) return false;
  const { starts, ends } = ensureRanges();
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (ipInt < starts[mid]) {
      hi = mid - 1;
    } else if (ipInt > ends[mid]) {
      lo = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

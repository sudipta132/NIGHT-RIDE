/**
 * Server-side validation helpers to reject obviously invalid client updates
 * (e.g. teleport hacks or NaN payloads) and generate collision-free room codes.
 */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'RACER';
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 14);
  return cleaned.length > 0 ? cleaned.toUpperCase() : 'RACER';
}

export function sanitizeCarId(raw: unknown): 'kaze' | 'kuro' | 'shinigami' {
  if (raw === 'kaze' || raw === 'kuro' || raw === 'shinigami') return raw;
  return 'kuro';
}

export function sanitizeHex(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return '#1e6bff';
}

export function sanitizeFinish(raw: unknown): 'metallic' | 'glossy' | 'matte' {
  if (raw === 'matte' || raw === 'glossy' || raw === 'metallic') return raw;
  return 'metallic';
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateTransformDelta(
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  elapsedSec: number
): boolean {
  const maxAllowedSpeedMs = 155; // Generous ceiling covering SHINIGAMI + Perfect Overdrive + latency bursts
  const dist = Math.hypot(nextX - prevX, nextZ - prevZ);
  return dist <= maxAllowedSpeedMs * Math.max(0.25, elapsedSec) + 22;
}

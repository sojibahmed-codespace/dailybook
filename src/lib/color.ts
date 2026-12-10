/** Android stores colours as one 32-bit ARGB number (e.g. 4294924831). */
export function argbToHex(argb: number): string {
  return '#' + (argb & 0xffffff).toString(16).padStart(6, '0').toUpperCase();
}

/** "#FF5A1F" + 0.15 -> "#FF5A1F26" (8-digit hex with alpha), for tinted tiles. */
export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return hex.slice(0, 7) + a.toString(16).padStart(2, '0').toUpperCase();
}

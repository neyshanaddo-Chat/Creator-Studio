/** Colour helpers for palette adjustments (HSL based). */
export function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}

export function hslToHex(h, s, l) {
  s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** saturation/brightness: -50..50 shift; contrast: -50..50 pushes lightness away from or towards 50%. */
export function adjust(hex, { saturation = 0, brightness = 0, contrast = 0 } = {}) {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? '')) return hex;
  const [h, s, l] = hexToHsl(hex);
  const l2 = 50 + (l - 50) * (1 + contrast / 100) + brightness;
  return hslToHex(h, s + saturation, l2);
}

export const ROLES = ['primary', 'secondary', 'accent', 'neutral'];

import { identityAnchors } from './promptCompiler.js';
import { PRESENTATIONS } from '../catalog/character.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SAFE_HEX = (h, fallback) => (/^#[0-9a-f]{6}$/i.test(h ?? '') ? h : fallback);

/**
 * Renders a character's saved identity as an SVG dossier sheet. This is a deterministic
 * layout of the configuration (not AI output) and works without any provider.
 * artwork: optional { mime, buffer } embedded as the hero image.
 */
export function renderCharacterSheet(ch, { styleName, palette, artwork } = {}) {
  const c = palette?.colors ?? {};
  const bg = '#0f1115';
  const ink = '#f2f3f5';
  const muted = '#9aa0aa';
  const accent = SAFE_HEX(c.accent, '#ff6a13');
  const { body, outfit, gear, locked } = identityAnchors(ch, { forPrompt: false });
  const pres = PRESENTATIONS.find((p) => p.id === ch.presentation?.layout)?.name ?? 'Full-body hero';
  const W = 1200, H = 1500;

  const wrap = (text, max = 52) => {
    const words = String(text ?? '').split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > max) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w;
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines;
  };

  let y = 0;
  const parts = [];
  const section = (title, items, x, startY, width = 520) => {
    let yy = startY;
    parts.push(`<text x="${x}" y="${yy}" fill="${accent}" font-size="15" letter-spacing="3" font-weight="700">${esc(title.toUpperCase())}</text>`);
    yy += 30;
    if (!items.length) { parts.push(`<text x="${x}" y="${yy}" fill="${muted}" font-size="18">Not set</text>`); return yy + 34; }
    for (const it of items.slice(0, 12)) {
      for (const [i, line] of wrap(it, Math.floor(width / 10.5)).entries()) {
        parts.push(`<text x="${x + (i ? 18 : 0)}" y="${yy}" fill="${ink}" font-size="19">${i ? '' : '— '}${esc(line)}</text>`);
        yy += 27;
      }
    }
    return yy + 22;
  };

  // Header
  parts.push(`<rect width="${W}" height="${H}" fill="${bg}"/>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="8" fill="${accent}"/>`);
  parts.push(`<text x="60" y="92" fill="${ink}" font-size="56" font-weight="800">${esc(ch.name)}</text>`);
  parts.push(`<text x="60" y="130" fill="${muted}" font-size="20" letter-spacing="2">${esc((ch.kind ?? '').toUpperCase())} · ${esc(styleName ?? 'No style selected')} · ${esc(pres)}</text>`);

  // Hero panel
  const hx = 60, hy = 170, hw = 500, hh = 700;
  parts.push(`<rect x="${hx}" y="${hy}" width="${hw}" height="${hh}" rx="16" fill="#171a21" stroke="#262a33"/>`);
  if (artwork) {
    parts.push(`<image href="data:${artwork.mime};base64,${artwork.buffer.toString('base64')}" x="${hx}" y="${hy}" width="${hw}" height="${hh}" preserveAspectRatio="xMidYMid slice" clip-path="url(#hero)"/>`);
  } else {
    parts.push(`<text x="${hx + hw / 2}" y="${hy + hh / 2 - 10}" fill="${muted}" font-size="20" text-anchor="middle">No artwork yet</text>`);
    parts.push(`<text x="${hx + hw / 2}" y="${hy + hh / 2 + 20}" fill="${muted}" font-size="16" text-anchor="middle">Generate or attach artwork in Character Design</text>`);
  }

  // Palette
  const roles = ['primary', 'secondary', 'accent', 'neutral'].filter((r) => c[r]);
  parts.push(`<text x="${hx}" y="${hy + hh + 50}" fill="${accent}" font-size="15" letter-spacing="3" font-weight="700">PALETTE</text>`);
  roles.forEach((r, i) => {
    const x = hx + i * 125;
    parts.push(`<rect x="${x}" y="${hy + hh + 70}" width="110" height="70" rx="10" fill="${SAFE_HEX(c[r], '#333333')}" stroke="#2c303a"/>`);
    parts.push(`<text x="${x}" y="${hy + hh + 165}" fill="${ink}" font-size="15">${esc(r)}</text>`);
    parts.push(`<text x="${x}" y="${hy + hh + 185}" fill="${muted}" font-size="14">${esc(c[r])}</text>`);
  });

  // Right column
  const rx = 620;
  y = 200;
  if (ch.description) y = section('Concept', [ch.description], rx, y);
  y = section('Appearance', body, rx, y);
  y = section('Outfit', outfit, rx, y);
  y = section('Equipment', gear, rx, y);
  if (locked.length) y = section('Consistency anchors', locked, rx, y);
  if (ch.personality) y = section('Personality', [ch.personality], rx, Math.min(y, H - 200));

  parts.push(`<text x="60" y="${H - 40}" fill="${muted}" font-size="14">Creative Studio character dossier · identity version ${ch.currentVersion ?? 1}</text>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Inter, Helvetica, Arial, sans-serif">`
    + `<defs><clipPath id="hero"><rect x="${hx}" y="${hy}" width="${hw}" height="${hh}" rx="16"/></clipPath></defs>`
    + parts.join('') + '</svg>';
}

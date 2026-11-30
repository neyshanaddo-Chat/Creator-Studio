/**
 * Marketing Studio campaign document, shared by the server (validation, exports) and the browser.
 * A campaign ties one brief and one brand to a set of coordinated deliverables. Each deliverable
 * has a format, copy, a status and a date on the content calendar, and links to the asset that
 * realises it: a Graphic Design design for visual formats (built from campaign layouts), or a
 * website, video, song or photo edit made in the other workspaces.
 */
import { newLayer, wrapText, blankDesign } from './design.js';
import { brandBrief } from './brand.js';

/** kind: design (built here as a Graphic Design document), website | video | music | photo (linked), copy (text only). */
export const FORMATS = {
  'instagram-post': { label: 'Instagram post', channel: 'Instagram', kind: 'design', w: 1080, h: 1350, social: true },
  'instagram-story': { label: 'Instagram story', channel: 'Instagram', kind: 'design', w: 1080, h: 1920, social: true },
  'facebook-post': { label: 'Facebook post', channel: 'Facebook', kind: 'design', w: 1080, h: 1080, social: true },
  'facebook-ad': { label: 'Facebook link ad', channel: 'Facebook', kind: 'design', w: 1200, h: 628, social: true },
  'linkedin-post': { label: 'LinkedIn post', channel: 'LinkedIn', kind: 'design', w: 1200, h: 627, social: true },
  'x-post': { label: 'X post', channel: 'X', kind: 'design', w: 1600, h: 900, social: true, captionMax: 280 },
  'pinterest-pin': { label: 'Pinterest pin', channel: 'Pinterest', kind: 'design', w: 1000, h: 1500, social: true },
  'youtube-thumbnail': { label: 'YouTube thumbnail', channel: 'YouTube', kind: 'design', w: 1280, h: 720 },
  'email-header': { label: 'Email header', channel: 'Email', kind: 'design', w: 1200, h: 400 },
  'banner-mrec': { label: 'Display ad 300×250', channel: 'Display ads', kind: 'design', w: 300, h: 250 },
  'banner-leaderboard': { label: 'Display ad 728×90', channel: 'Display ads', kind: 'design', w: 728, h: 90 },
  'banner-skyscraper': { label: 'Display ad 160×600', channel: 'Display ads', kind: 'design', w: 160, h: 600 },
  'poster-a4': { label: 'Poster A4', channel: 'Print', kind: 'design', w: 1240, h: 1754, print: true },
  'flyer-a5': { label: 'Flyer A5', channel: 'Print', kind: 'design', w: 874, h: 1240, print: true },
  'landing-page': { label: 'Landing page', channel: 'Web', kind: 'website' },
  'promo-video': { label: 'Promo video 16:9', channel: 'Video', kind: 'video', aspect: '16:9' },
  'social-video': { label: 'Social video 9:16', channel: 'Video', kind: 'video', aspect: '9:16' },
  jingle: { label: 'Jingle or soundtrack', channel: 'Audio', kind: 'music' },
  photo: { label: 'Edited photo', channel: 'Photography', kind: 'photo' },
  email: { label: 'Email newsletter', channel: 'Email', kind: 'copy' },
  'press-release': { label: 'Press release', channel: 'PR', kind: 'copy' },
};
/** Asset types a linked deliverable accepts. */
export const KIND_TYPES = { design: ['design'], website: ['website'], video: ['video-project', 'video'], music: ['music-project', 'music', 'audio'], photo: ['photo-edit', 'image'], copy: [] };
export const STATUSES = { idea: 'Idea', draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', published: 'Published' };
export const OBJECTIVES = { awareness: 'Awareness', launch: 'Launch', sales: 'Sales and offers', leads: 'Leads and sign-ups', event: 'Event attendance', engagement: 'Engagement', retention: 'Loyalty and retention' };
export const LAYOUTS = { auto: 'Automatic', 'image-top': 'Photo with text below', bold: 'Bold type', split: 'Photo beside text', overlay: 'Text over photo' };

/** Built-in reusable campaign templates: deliverables with a day offset from the start date. */
export const TEMPLATES = {
  'product-launch': {
    label: 'Product launch', objective: 'launch', days: 21, description: 'Teaser, launch day and follow-up across social, email, web and video.',
    deliverables: [['instagram-post', 'Teaser', 0], ['instagram-story', 'Countdown story', 5], ['x-post', 'Teaser post', 6], ['landing-page', 'Launch page', 7], ['email', 'Launch email', 7], ['instagram-post', 'Launch post', 7], ['facebook-ad', 'Launch ad', 7], ['promo-video', 'Launch film', 7], ['linkedin-post', 'Launch announcement', 8], ['instagram-post', 'Customer reaction', 14], ['email', 'Follow-up email', 18]],
    events: [[7, 'Launch day']],
  },
  'seasonal-sale': {
    label: 'Seasonal sale', objective: 'sales', days: 14, description: 'Announce, remind and close a time-limited offer.',
    deliverables: [['email', 'Sale announcement', 0], ['instagram-post', 'Sale announcement', 0], ['instagram-story', 'Offer story', 1], ['facebook-ad', 'Offer ad', 1], ['banner-mrec', 'Display ad', 1], ['banner-leaderboard', 'Display ad', 1], ['email-header', 'Email header', 0], ['instagram-story', 'Last chance story', 12], ['email', 'Last chance email', 13]],
    events: [[0, 'Sale starts'], [13, 'Sale ends']],
  },
  event: {
    label: 'Event promotion', objective: 'event', days: 28, description: 'Save the date, tickets, reminders and the day itself.',
    deliverables: [['email', 'Save the date', 0], ['poster-a4', 'Event poster', 0], ['instagram-post', 'Save the date', 0], ['landing-page', 'Event page', 0], ['linkedin-post', 'Speaker announcement', 7], ['instagram-story', 'Tickets on sale', 7], ['flyer-a5', 'Event flyer', 7], ['email', 'One week to go', 21], ['instagram-story', 'Tonight', 28]],
    events: [[28, 'Event day']],
  },
  awareness: {
    label: 'Brand awareness', objective: 'awareness', days: 30, description: 'A steady month of brand storytelling across channels.',
    deliverables: [['instagram-post', 'Brand story 1', 0], ['social-video', 'Brand film (vertical)', 3], ['linkedin-post', 'Founder note', 5], ['pinterest-pin', 'Inspiration pin', 8], ['instagram-post', 'Brand story 2', 10], ['youtube-thumbnail', 'Brand film thumbnail', 12], ['promo-video', 'Brand film', 12], ['instagram-post', 'Brand story 3', 20], ['x-post', 'Brand story thread', 24]],
    events: [],
  },
  'app-launch': {
    label: 'App launch', objective: 'leads', days: 14, description: 'Drive downloads with store-ready social, ads and a landing page.',
    deliverables: [['landing-page', 'App page', 0], ['instagram-post', 'Now available', 0], ['instagram-story', 'Download now', 0], ['x-post', 'Launch post', 0], ['facebook-ad', 'Install ad', 1], ['social-video', 'App walkthrough', 2], ['email', 'Launch email', 0], ['linkedin-post', 'Behind the build', 4]],
    events: [[0, 'Store release']],
  },
};

const str = (v, max = 200, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const pick = (v, obj, d) => (Object.hasOwn(obj, v) ? v : d);
const ref = (v) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v) => (typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);
const time = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
let counter = 0;
export const uid = (p = 'dlv') => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const id = (v, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : uid(p));

export function sanitizeCopy(c = {}) {
  return {
    headline: str(c.headline, 200), body: str(c.body, 4000), cta: str(c.cta, 80), caption: str(c.caption, 2200),
    hashtags: (Array.isArray(c.hashtags) ? c.hashtags : typeof c.hashtags === 'string' ? c.hashtags.split(/[\s,]+/) : [])
      .map((h) => String(h).replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 60)).filter(Boolean).slice(0, 30),
  };
}

export function sanitizeDeliverable(d = {}) {
  const format = pick(d.format, FORMATS, 'instagram-post');
  return {
    id: id(d.id, 'dlv'), format, name: str(d.name, 120, FORMATS[format].label) || FORMATS[format].label,
    status: pick(d.status, STATUSES, 'idea'), date: date(d.date), time: time(d.time),
    copy: sanitizeCopy(d.copy), assetId: FORMATS[format].kind === 'copy' ? null : ref(d.assetId),
    layout: pick(d.layout, LAYOUTS, 'auto'), notes: str(d.notes, 2000),
  };
}

export function sanitizeCampaign(c = {}) {
  const seen = new Set();
  const start = date(c.startDate), end = date(c.endDate);
  return {
    brandId: ref(c.brandId), objective: pick(c.objective, OBJECTIVES, 'awareness'),
    audience: str(c.audience, 1000), offer: str(c.offer, 1000), message: str(c.message, 2000), cta: str(c.cta, 120),
    url: /^https?:\/\/[^\s"<>]{1,500}$/.test(c.url ?? '') ? c.url : '', tone: str(c.tone, 300),
    startDate: start, endDate: start && end && end < start ? start : end,
    keyVisualAssetId: ref(c.keyVisualAssetId),
    deliverables: (Array.isArray(c.deliverables) ? c.deliverables : []).slice(0, 200).map(sanitizeDeliverable).filter((d) => (seen.has(d.id) ? false : seen.add(d.id))),
    events: (Array.isArray(c.events) ? c.events : []).slice(0, 100).map((e) => ({ id: id(e?.id, 'evt'), date: date(e?.date), title: str(e?.title, 120, 'Milestone') || 'Milestone' })).filter((e) => e.date),
    notes: str(c.notes, 4000),
  };
}

/** Date arithmetic on YYYY-MM-DD strings (UTC, so no time-zone drift). */
export function addDays(d, n) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Six weeks of dates (Monday first) covering a month. month is 1–12. */
export function monthGrid(year, month) {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -dow);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** A new campaign from a template (or blank), scheduled from a start date. */
export function newCampaign({ template = 'blank', startDate = todayIso(), brandId = null, message = '' } = {}) {
  const t = TEMPLATES[template];
  if (!t) return sanitizeCampaign({ startDate, endDate: addDays(startDate, 13), brandId, message, deliverables: [] });
  return sanitizeCampaign({
    objective: t.objective, startDate, endDate: addDays(startDate, t.days), brandId, message,
    deliverables: t.deliverables.map(([format, name, day]) => ({ format, name, date: addDays(startDate, day), status: 'idea' })),
    events: t.events.map(([day, title]) => ({ date: addDays(startDate, day), title })),
  });
}

/** A campaign saved as a reusable template: formats, names and day offsets, no copy or assets. */
export function campaignToTemplate(c) {
  const start = c.startDate ?? c.deliverables.map((d) => d.date).filter(Boolean).sort()[0] ?? todayIso();
  const off = (d) => (d ? Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) : 0);
  return {
    objective: c.objective, days: c.endDate ? off(c.endDate) : 14, tone: c.tone, audience: c.audience,
    deliverables: c.deliverables.map((d) => [d.format, d.name, off(d.date), d.layout]),
    events: c.events.map((e) => [off(e.date), e.title]),
  };
}
export function campaignFromTemplateData(data, startDate = todayIso()) {
  return sanitizeCampaign({
    objective: data?.objective, tone: data?.tone, audience: data?.audience, startDate, endDate: addDays(startDate, Math.max(0, Math.min(3650, +data?.days || 14))),
    deliverables: (data?.deliverables ?? []).map(([format, name, day, layout]) => ({ format, name, layout, date: addDays(startDate, Math.max(-3650, Math.min(3650, +day || 0))) })),
    events: (data?.events ?? []).map(([day, title]) => ({ title, date: addDays(startDate, +day || 0) })),
  });
}

/** Readiness checks shown before launch. Each: { level: 'warn'|'info', deliverableId?, text }. */
export function campaignChecks(c) {
  const out = [];
  if (!c.brandId) out.push({ level: 'warn', text: 'No brand is linked, so designs use neutral colours.' });
  if (!c.message.trim()) out.push({ level: 'warn', text: 'Add the key message to the brief.' });
  for (const d of c.deliverables) {
    const f = FORMATS[d.format];
    const name = `${d.name} (${f.label})`;
    if (!d.copy.headline && !d.copy.body) out.push({ level: 'warn', deliverableId: d.id, text: `${name} has no copy.` });
    if (f.kind !== 'copy' && !d.assetId) out.push({ level: 'warn', deliverableId: d.id, text: `${name} has no ${f.kind === 'design' ? 'design' : `linked ${f.kind}`} yet.` });
    if (!d.date) out.push({ level: 'info', deliverableId: d.id, text: `${name} is not on the calendar.` });
    else if ((c.startDate && d.date < c.startDate) || (c.endDate && d.date > c.endDate)) out.push({ level: 'info', deliverableId: d.id, text: `${name} is scheduled outside the campaign dates.` });
    if (f.captionMax && captionText(d).length > f.captionMax) out.push({ level: 'warn', deliverableId: d.id, text: `${name}: the post text is ${captionText(d).length} characters; ${f.channel} allows ${f.captionMax}.` });
    if (d.status === 'scheduled' && !d.date) out.push({ level: 'warn', deliverableId: d.id, text: `${name} is marked scheduled but has no date.` });
  }
  return out;
}
/** The text posted with a social deliverable: caption (or headline) plus hashtags. */
export const captionText = (d) => [d.copy.caption || d.copy.headline, d.copy.hashtags.map((h) => `#${h}`).join(' ')].filter(Boolean).join('\n\n');

// ---------- prompts ----------

const briefLines = (c, brand, name) => [
  `Campaign: "${name}". Objective: ${OBJECTIVES[c.objective]}.`,
  c.message ? `Key message: ${c.message}` : '', c.audience ? `Audience: ${c.audience}` : '', c.offer ? `Offer: ${c.offer}` : '',
  c.cta ? `Call to action: ${c.cta}` : '', c.url ? `Link: ${c.url}` : '', c.tone ? `Tone of voice: ${c.tone}` : '',
  c.startDate ? `Runs ${c.startDate}${c.endDate ? ` to ${c.endDate}` : ''}.` : '', brandBrief(brand, { guidelines: 1200 }),
].filter(Boolean);
const COPY_FIELDS = '"headline":"short headline for the visual (max 8 words)","body":"one or two supporting sentences (for email and press release: the full text)","cta":"button text, 1 to 4 words","caption":"post text for social formats, otherwise empty","hashtags":["for social formats only, without #"]';

/** Prompt for planning deliverables, copy and schedule from the brief. */
export function planPrompt(c, { brand, name, count = 8 }) {
  const days = c.startDate && c.endDate ? Math.round((Date.parse(c.endDate) - Date.parse(c.startDate)) / 86400000) : 14;
  return [
    'Plan a coordinated marketing campaign: choose the deliverables, write the copy for each, and schedule them.',
    ...briefLines(c, brand, name),
    `Plan about ${count} deliverables over ${days + 1} days (day 0 is the start). Use only these formats: ${Object.entries(FORMATS).map(([k, f]) => `${k} (${f.label})`).join(', ')}.`,
    'Keep one consistent message across all deliverables, adapted to each channel. X posts must stay under 280 characters including hashtags.',
    'Answer with JSON only, no prose and no code fences, in this shape:',
    `{"deliverables":[{"format":"one of the format ids","name":"short name","day":0,${COPY_FIELDS}}]}`,
  ].join('\n');
}

/** Prompt for writing (or rewriting) copy for existing deliverables. */
export function copyPrompt(c, { brand, name, deliverables, guidance = '' }) {
  return [
    'Write marketing copy for these campaign deliverables. Keep one consistent message adapted to each channel.',
    ...briefLines(c, brand, name),
    guidance ? `Extra direction: ${guidance}` : '',
    'Deliverables:',
    ...deliverables.map((d) => `- id ${d.id}: ${FORMATS[d.format].label} on ${FORMATS[d.format].channel}, named "${d.name}"${d.date ? `, goes out ${d.date}` : ''}${d.notes ? `. Notes: ${d.notes.slice(0, 200)}` : ''}`),
    'X posts must stay under 280 characters including hashtags.',
    'Answer with JSON only, no prose and no code fences, in this shape:',
    `{"deliverables":[{"id":"the id given",${COPY_FIELDS}}]}`,
  ].filter(Boolean).join('\n');
}

/** Prompt for the campaign's key visual (image provider). */
export function keyVisualPrompt(c, { brand, extra = '' }) {
  return [
    'Key visual for a marketing campaign, no text or lettering in the image.',
    c.message ? `Concept: ${c.message.slice(0, 400)}.` : '', c.offer ? `About: ${c.offer.slice(0, 200)}.` : '',
    extra, brand ? brandBrief(brand, { guidelines: 200 }) : '',
    'Clean composition with space for a headline, high quality commercial photography or illustration.',
  ].filter(Boolean).join(' ');
}

function parseJson(text) {
  const s = String(text ?? '').replace(/```(?:json)?/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('The model did not return valid campaign JSON.');
  try { return JSON.parse(s.slice(a, b + 1)); } catch { throw new Error('The model did not return valid campaign JSON.'); }
}
/** Validated plan: deliverables with format, name, day offset and copy. */
export function parsePlan(text) {
  const j = parseJson(text);
  const list = (Array.isArray(j.deliverables) ? j.deliverables : []).filter((d) => d && Object.hasOwn(FORMATS, d.format)).slice(0, 40);
  if (!list.length) throw new Error('The model did not return valid campaign JSON with any known formats.');
  return list.map((d) => ({ format: d.format, name: str(d.name, 120) || FORMATS[d.format].label, day: Math.max(0, Math.min(365, Math.round(+d.day || 0))), copy: sanitizeCopy(d) }));
}
/** Validated copy keyed by deliverable id. */
export function parseCopy(text, ids) {
  const j = parseJson(text);
  const out = new Map();
  for (const d of Array.isArray(j.deliverables) ? j.deliverables : []) if (d && ids.includes(d.id)) out.set(d.id, sanitizeCopy(d));
  if (!out.size) throw new Error('The model did not return copy for any of the deliverables.');
  return out;
}

// ---------- layouts ----------

/** Largest font size (≤ max) at which text wraps into the box. */
function fitSize(text, w, h, { max, min = 8, lineHeight = 1.12, weight = 800 }) {
  for (let size = Math.round(max); size > min; size = Math.floor(size * 0.92)) {
    const est = { text, w, fontSize: size, letterSpacing: 0, uppercase: false };
    const k = weight >= 700 ? 0.58 : 0.52;
    const lines = wrapText(est, (s) => s.length * size * k);
    if (lines.length * size * lineHeight <= h && lines.every((l) => l.length * size * k <= w * 1.02)) return size;
  }
  return min;
}

/**
 * A Graphic Design document for a visual deliverable: role-bound colours and fonts (so the
 * brand applies), the key visual, the logo and the deliverable's copy.
 */
export function deliverableDesign(d, { keyVisualAssetId = null, logoAssetId = null, campaignCta = '' } = {}) {
  const f = FORMATS[d.format];
  const W = f.w, H = f.h, r = W / H, s = Math.min(W, H);
  const doc = blankDesign({ width: W, height: H, background: '#f4f1ea' });
  doc.backgroundRole = 'neutral';
  const headline = d.copy.headline || d.name;
  const body = d.copy.body;
  const cta = d.copy.cta || campaignCta;
  let layout = d.layout === 'auto' ? (r > 3 ? 'strip' : r < 0.45 ? 'tower' : !keyVisualAssetId ? 'bold' : r > 1.25 ? 'split' : 'image-top') : d.layout;
  if (!keyVisualAssetId && layout !== 'bold' && layout !== 'strip' && layout !== 'tower') layout = 'bold';
  if (r > 3) layout = 'strip';
  const L = [];
  const T = (o) => newLayer('text', doc, { fontRole: o.fontRole ?? 'heading', align: 'left', lineHeight: 1.12, ...o });
  const img = (o) => newLayer('image', doc, { name: 'Key visual', assetId: keyVisualAssetId, fit: 'cover', ...o });
  const button = (x, y, w, h, text, { dark = false } = {}) => {
    if (!text) return;
    L.push(newLayer('rect', doc, { name: 'Button', x, y, w, h, radius: Math.round(h / 2), fill: '#ff6a13', fillRole: 'accent', strokeWidth: 0 }));
    L.push(T({ name: 'Call to action', x, y: y + (h - h * 0.42) / 2 - h * 0.04, w, h: h * 0.5, text, fontRole: 'body', fontSize: Math.round(h * 0.38), fontWeight: 700, align: 'center', lineHeight: 1.2, color: dark ? '#111111' : '#f4f1ea', colorRole: dark ? 'primary' : 'neutral' }));
  };
  const logo = (x, y, w, h) => { if (logoAssetId) L.push(newLayer('image', doc, { name: 'Logo', assetId: logoAssetId, x, y, w, h, fit: 'contain' })); };
  const pad = Math.round(s * 0.07);

  if (layout === 'strip') {
    // Thin banners: logo, headline and button in one row.
    const h = H - pad * 0.8;
    logo(pad * 0.5, (H - h) / 2, h * 1.6, h);
    const x0 = logoAssetId ? pad * 0.5 + h * 1.8 : pad;
    const bw = cta ? Math.min(W * 0.22, h * 3.6) : 0;
    const tw = W - x0 - bw - pad * 1.2;
    const size = fitSize(headline, tw, H * 0.7, { max: H * 0.42 });
    L.push(T({ name: 'Headline', x: x0, y: (H - size * 1.12) / 2, w: tw, h: size * 1.3, text: headline, fontSize: size, fontWeight: 800, color: '#111111', colorRole: 'primary' }));
    button(W - bw - pad * 0.5, H * 0.22, bw, H * 0.56, cta);
  } else if (layout === 'tower') {
    // Skyscrapers: headline, picture, button stacked.
    const tw = W - pad * 2;
    const size = fitSize(headline, tw, H * 0.3, { max: W * 0.2 });
    L.push(T({ name: 'Headline', x: pad, y: pad * 1.2, w: tw, h: H * 0.3, text: headline, fontSize: size, fontWeight: 800, color: '#111111', colorRole: 'primary' }));
    if (keyVisualAssetId) L.push(img({ x: 0, y: H * 0.38, w: W, h: H * 0.38 }));
    else L.push(newLayer('rect', doc, { name: 'Accent', x: pad, y: H * 0.42, w: tw * 0.4, h: Math.max(3, s * 0.03), fill: '#ff6a13', fillRole: 'accent', strokeWidth: 0 }));
    button(pad, H * 0.82, tw, Math.min(H * 0.08, W * 0.3), cta);
    logo(pad, H - pad * 1.6, tw, pad);
  } else if (layout === 'bold') {
    doc.background = '#111111'; doc.backgroundRole = 'primary';
    const tw = W - pad * 2;
    L.push(newLayer('rect', doc, { name: 'Accent bar', x: pad, y: pad, w: Math.round(s * 0.14), h: Math.max(3, Math.round(s * 0.02)), fill: '#ff6a13', fillRole: 'accent', strokeWidth: 0 }));
    const hh = H * (body ? 0.42 : 0.55);
    const size = fitSize(headline, tw, hh, { max: s * 0.16 });
    L.push(T({ name: 'Headline', x: pad, y: pad * 1.8, w: tw, h: hh, text: headline, fontSize: size, fontWeight: 800, lineHeight: 1.05, color: '#f4f1ea', colorRole: 'neutral' }));
    if (body) {
      const bs = fitSize(body, tw * 0.9, H * 0.2, { max: s * 0.045, weight: 400 });
      L.push(T({ name: 'Body', x: pad, y: pad * 1.8 + hh + pad * 0.4, w: tw * 0.9, h: H * 0.2, text: body, fontRole: 'body', fontSize: bs, fontWeight: 400, lineHeight: 1.35, color: '#f4f1ea', colorRole: 'neutral' }));
    }
    const bh = Math.round(s * 0.09);
    button(pad, H - pad - bh, Math.min(tw, bh * 4.2), bh, cta, { dark: true });
    logo(W - pad - s * 0.22, H - pad - bh, s * 0.22, bh);
  } else if (layout === 'split') {
    const half = W * 0.5;
    L.push(img({ x: half, y: 0, w: W - half, h: H }));
    const tw = half - pad * 1.6;
    logo(pad, pad * 0.8, s * 0.24, s * 0.1);
    const hh = H * (body ? 0.4 : 0.5);
    const size = fitSize(headline, tw, hh, { max: s * 0.13 });
    L.push(T({ name: 'Headline', x: pad, y: H * 0.24, w: tw, h: hh, text: headline, fontSize: size, fontWeight: 800, lineHeight: 1.05, color: '#111111', colorRole: 'primary' }));
    if (body) {
      const bs = fitSize(body, tw, H * 0.18, { max: s * 0.05, weight: 400 });
      L.push(T({ name: 'Body', x: pad, y: H * 0.24 + hh + pad * 0.3, w: tw, h: H * 0.18, text: body, fontRole: 'body', fontSize: bs, fontWeight: 400, lineHeight: 1.35, color: '#555555', colorRole: 'secondary' }));
    }
    const bh = Math.round(s * 0.11);
    button(pad, H - pad - bh, Math.min(tw, bh * 4), bh, cta);
  } else if (layout === 'overlay') {
    L.push(img({ x: 0, y: 0, w: W, h: H }));
    L.push(newLayer('rect', doc, { name: 'Shade', x: 0, y: H * 0.45, w: W, h: H * 0.55, fill: '#111111', fillRole: 'primary', opacity: 0.72, strokeWidth: 0 }));
    const tw = W - pad * 2;
    const size = fitSize(headline, tw, H * 0.22, { max: s * 0.12 });
    L.push(T({ name: 'Headline', x: pad, y: H * 0.5, w: tw, h: H * 0.22, text: headline, fontSize: size, fontWeight: 800, lineHeight: 1.05, color: '#f4f1ea', colorRole: 'neutral' }));
    if (body) {
      const bs = fitSize(body, tw, H * 0.1, { max: s * 0.04, weight: 400 });
      L.push(T({ name: 'Body', x: pad, y: H * 0.73, w: tw, h: H * 0.1, text: body, fontRole: 'body', fontSize: bs, fontWeight: 400, lineHeight: 1.3, color: '#f4f1ea', colorRole: 'neutral' }));
    }
    const bh = Math.round(s * 0.08);
    button(pad, H - pad - bh, Math.min(tw, bh * 4.2), bh, cta);
    logo(W - pad - s * 0.2, pad, s * 0.2, s * 0.08);
  } else {
    // image-top
    const ih = H * 0.55;
    L.push(img({ x: 0, y: 0, w: W, h: ih }));
    logo(pad, pad * 0.7, s * 0.22, s * 0.09);
    const tw = W - pad * 2;
    const hh = (H - ih) * (body ? 0.42 : 0.55);
    const size = fitSize(headline, tw, hh, { max: s * 0.1 });
    L.push(T({ name: 'Headline', x: pad, y: ih + pad * 0.7, w: tw, h: hh, text: headline, fontSize: size, fontWeight: 800, lineHeight: 1.05, color: '#111111', colorRole: 'primary' }));
    if (body) {
      const bs = fitSize(body, tw, (H - ih) * 0.24, { max: s * 0.04, weight: 400 });
      L.push(T({ name: 'Body', x: pad, y: ih + pad * 0.7 + hh + pad * 0.2, w: tw, h: (H - ih) * 0.24, text: body, fontRole: 'body', fontSize: bs, fontWeight: 400, lineHeight: 1.35, color: '#555555', colorRole: 'secondary' }));
    }
    const bh = Math.round(s * 0.085);
    button(pad, H - pad - bh, Math.min(tw, bh * 4.2), bh, cta);
  }
  doc.layers = L.map((l) => ({ ...l, x: Math.round(l.x), y: Math.round(l.y), w: Math.max(1, Math.round(l.w)), h: Math.max(0, Math.round(l.h)) }));
  return doc;
}

// ---------- exports ----------

const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line) => {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
};
/** iCalendar file with one event per scheduled deliverable and milestone. */
export function toIcs(c, { name, stamp = new Date().toISOString() }) {
  const dt = stamp.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ev = [];
  const day = (d) => d.replace(/-/g, '');
  for (const d of c.deliverables.filter((x) => x.date)) {
    const f = FORMATS[d.format];
    const when = d.time ? [`DTSTART:${day(d.date)}T${d.time.replace(':', '')}00`, 'DURATION:PT30M'] : [`DTSTART;VALUE=DATE:${day(d.date)}`, `DTEND;VALUE=DATE:${day(addDays(d.date, 1))}`];
    ev.push(['BEGIN:VEVENT', `UID:${d.id}@creative-studio`, `DTSTAMP:${dt}`, ...when, `SUMMARY:${icsEsc(`${d.name} · ${f.label}`)}`,
      `DESCRIPTION:${icsEsc([`${name} · ${f.channel} · ${STATUSES[d.status]}`, d.copy.headline, d.copy.cta].filter(Boolean).join('\n'))}`, `CATEGORIES:${icsEsc(f.channel)}`, 'END:VEVENT']);
  }
  for (const e of c.events) ev.push(['BEGIN:VEVENT', `UID:${e.id}@creative-studio`, `DTSTAMP:${dt}`, `DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(addDays(e.date, 1))}`, `SUMMARY:${icsEsc(`${name}: ${e.title}`)}`, 'END:VEVENT']);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Creative Studio//Marketing//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEsc(name)}`, ...ev.flat(), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

/** Copy deck as CSV, one row per deliverable. */
export function toCsv(c) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['date,time,channel,format,name,status,headline,body,cta,caption,hashtags',
    ...[...c.deliverables].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999')).map((d) => [d.date ?? '', d.time, FORMATS[d.format].channel, FORMATS[d.format].label, d.name, STATUSES[d.status], d.copy.headline, d.copy.body, d.copy.cta, d.copy.caption, d.copy.hashtags.map((h) => `#${h}`).join(' ')].map(q).join(','))].join('\n');
}

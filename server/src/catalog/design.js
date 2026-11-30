/** Built-in colour palettes, typography and materials shared by all workspaces. */
const P = (id, name, primary, secondary, accent, neutral, finish = 'matte') => ({ id, name, colors: { primary, secondary, accent, neutral }, finish });

export const PALETTES = [
  P('tactical', 'Tactical', '#111111', '#4b5320', '#b0172b', '#2b2b28'),
  P('cyberpunk', 'Cyberpunk', '#1e1f26', '#00a3ff', '#ff1fa6', '#3a3b45', 'glossy'),
  P('street-culture', 'Street culture', '#0b0b0b', '#ffd400', '#ffffff', '#3a3a3a'),
  P('industrial', 'Industrial', '#53565a', '#9a9ea3', '#f2b705', '#2d2f31', 'metallic'),
  P('orange-warrior', 'Orange warrior', '#0e0e0e', '#cc5500', '#f3e9d2', '#3b2f28'),
  P('dark-fantasy', 'Dark fantasy', '#0d0b0a', '#8c6239', '#8b0a1a', '#2a2420', 'metallic'),
  P('anime-energy', 'Anime energy', '#14213d', '#ffffff', '#1f8bff', '#5c6b8a'),
  P('toxic-neon', 'Toxic neon', '#0a0a0a', '#a6ff00', '#ffffff', '#2f3a21', 'glossy'),
  P('royal', 'Royal', '#4b1c71', '#0d0d0d', '#d4af37', '#2a1d36', 'metallic'),
  P('minimalist', 'Minimalist', '#ffffff', '#333333', '#ff6a13', '#e6e6e6'),
  P('arctic', 'Arctic', '#f7fbff', '#9fd8ef', '#c0c6cc', '#dfe8ee', 'reflective'),
  P('desert', 'Desert', '#d8c3a5', '#7a5230', '#b7410e', '#a68a64'),
];

export const MATERIALS = ['cotton', 'denim', 'leather', 'suede', 'nylon', 'mesh', 'rubber', 'carbon fibre', 'metal', 'glass', 'matte plastic', 'glossy plastic', 'reflective', 'distressed'];
export const FINISHES = ['matte', 'satin', 'glossy', 'metallic', 'reflective', 'distressed'];

export const TYPOGRAPHY = [
  { group: 'Street', fonts: [
    { name: 'Graffiti', css: '"Permanent Marker", cursive', google: 'Permanent Marker' },
    { name: 'Brush lettering', css: '"Rock Salt", cursive', google: 'Rock Salt' },
    { name: 'Distressed bold', css: '"Bungee", sans-serif', google: 'Bungee' },
    { name: 'Condensed', css: '"Bebas Neue", sans-serif', google: 'Bebas Neue' },
  ] },
  { group: 'Technical', fonts: [
    { name: 'Geometric sans', css: '"Space Grotesk", sans-serif', google: 'Space Grotesk' },
    { name: 'Monospaced', css: '"JetBrains Mono", monospace', google: 'JetBrains Mono' },
    { name: 'Futuristic', css: '"Orbitron", sans-serif', google: 'Orbitron' },
    { name: 'Stencil', css: '"Stardos Stencil", sans-serif', google: 'Stardos Stencil' },
  ] },
  { group: 'Editorial', fonts: [
    { name: 'Elegant serif', css: '"Playfair Display", serif', google: 'Playfair Display' },
    { name: 'Condensed serif', css: '"Instrument Serif", serif', google: 'Instrument Serif' },
    { name: 'Minimal sans', css: '"Inter", sans-serif', google: 'Inter' },
  ] },
  { group: 'Comic and anime', fonts: [
    { name: 'Expressive display', css: '"Bangers", cursive', google: 'Bangers' },
    { name: 'Hand-drawn', css: '"Patrick Hand", cursive', google: 'Patrick Hand' },
    { name: 'Action', css: '"Luckiest Guy", cursive', google: 'Luckiest Guy' },
  ] },
];

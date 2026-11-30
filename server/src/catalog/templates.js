import { now } from '../lib/util.js';

/** Built-in starting points. Users can save their own from any character. */
export const BUILT_IN_TEMPLATES = [
  {
    id: 'tpl-street-runner', workspace: 'character', name: 'Street runner',
    description: 'Streetwear hero with oversized layers and sneakers.',
    data: {
      kind: 'human',
      appearance: { age: 'young adult', build: 'athletic', height: 'average', proportions: 'heroic', skin: 'deep brown skin', hairStyle: 'locs', hairColour: 'black', eyes: 'brown', expression: 'confident smirk' },
      clothing: [
        { slot: 'top', item: 'oversized hoodie', material: 'cotton', colour: '#111111' },
        { slot: 'outerwear', item: 'bomber jacket', material: 'nylon', colour: '#4b5320' },
        { slot: 'bottom', item: 'cargo trousers', material: 'nylon', colour: '#2b2b28' },
        { slot: 'footwear', item: 'high-top trainers', material: 'leather', colour: '#f3e9d2' },
        { slot: 'accessories', item: 'chain necklace', material: 'metal', colour: '#c0c6cc' },
      ],
      equipment: [],
      presentation: { layout: 'full-body-hero', pose: 'hands in pockets', expression: 'confident smirk', camera: 'low angle' },
      style: { styleId: 'streetwear-illustration' }, palette: { paletteId: 'tactical' },
    },
  },
  {
    id: 'tpl-cyber-ronin', workspace: 'character', name: 'Cyber ronin',
    description: 'Futuristic swordsman with cybernetic arm and tech-wear.',
    data: {
      kind: 'human',
      appearance: { age: 'adult', build: 'lanky', height: 'tall', proportions: 'realistic', skin: 'olive skin', hairStyle: 'undercut', hairColour: 'silver', eyes: 'cybernetic optics', expression: 'calm', modifications: ['prosthetic arm', 'respirator'] },
      clothing: [
        { slot: 'outerwear', item: 'technical shell jacket', material: 'nylon', colour: '#1e1f26' },
        { slot: 'bottom', item: 'tactical trousers', material: 'nylon', colour: '#3a3b45' },
        { slot: 'footwear', item: 'combat boots', material: 'rubber', colour: '#111111' },
      ],
      equipment: [{ category: 'futuristic', item: 'energy blade', material: 'carbon fibre', colour: '#00a3ff' }, { category: 'futuristic', item: 'mechanical arm', material: 'metal', colour: '#9a9ea3' }],
      presentation: { layout: 'cinematic-action', pose: 'weapon ready', expression: 'determined', camera: 'three-quarter' },
      style: { styleId: 'cyberpunk-realism' }, palette: { paletteId: 'cyberpunk' },
    },
  },
  {
    id: 'tpl-ember-knight', workspace: 'character', name: 'Ember knight',
    description: 'Dark fantasy knight in blackened plate.',
    data: {
      kind: 'fantasy',
      appearance: { age: 'adult', build: 'muscular', height: 'towering', proportions: 'heroic', skin: 'pale skin', hairStyle: 'long straight', hairColour: 'white', eyes: 'glowing', expression: 'menacing', markings: ['scar over eye'] },
      clothing: [{ slot: 'headwear', item: 'tactical helmet', material: 'metal', colour: '#0d0b0a', details: 'horned, blackened steel' }],
      equipment: [{ category: 'traditional', item: 'longsword', material: 'metal', colour: '#8c6239' }, { category: 'fantasy', item: 'bone armour', material: 'metal', colour: '#2a2420' }],
      presentation: { layout: 'editorial-asymmetric', pose: 'standing relaxed', expression: 'menacing', camera: 'low angle' },
      style: { styleId: 'dark-fantasy' }, palette: { paletteId: 'dark-fantasy' },
    },
  },
];

export function seedTemplates(db) {
  const st = db.prepare(`INSERT INTO templates (id, owner_id, workspace, name, description, data, created_at) VALUES (?, NULL, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, data = excluded.data`);
  for (const t of BUILT_IN_TEMPLATES) st.run(t.id, t.workspace, t.name, t.description, JSON.stringify(t.data), now());
}

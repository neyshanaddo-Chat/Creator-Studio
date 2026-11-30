/** Option catalogue for the Character Design workspace. Values are suggestions; free text is also accepted. */
export const CHARACTER_KINDS = [
  { id: 'human', name: 'Human' }, { id: 'anime', name: 'Anime character' }, { id: 'cartoon', name: 'Cartoon character' },
  { id: 'creature', name: 'Creature or monster' }, { id: 'animal', name: 'Animal' }, { id: 'robot', name: 'Robot' },
  { id: 'fantasy', name: 'Fantasy character' }, { id: 'superhero', name: 'Superhero' }, { id: 'villain', name: 'Villain' },
  { id: 'npc', name: 'Game character or NPC' }, { id: 'world', name: 'World or environment' },
];

export const APPEARANCE_FIELDS = [
  { key: 'age', label: 'Apparent age', options: ['child', 'teen', 'young adult', 'adult', 'middle-aged', 'elder', 'ageless'] },
  { key: 'build', label: 'Body build', options: ['slim', 'athletic', 'muscular', 'stocky', 'heavy', 'lanky', 'petite'] },
  { key: 'height', label: 'Height', options: ['short', 'average', 'tall', 'towering'] },
  { key: 'proportions', label: 'Body proportions', options: ['realistic', 'heroic', 'chibi', 'elongated fashion', 'exaggerated cartoon'] },
  { key: 'faceShape', label: 'Facial structure', options: ['oval', 'square jaw', 'angular', 'round', 'heart', 'long', 'non-human'] },
  { key: 'skin', label: 'Skin or surface', options: ['deep brown skin', 'brown skin', 'olive skin', 'tan skin', 'fair skin', 'pale skin', 'scales', 'fur', 'chrome plating', 'matte armour plating', 'stone'] },
  { key: 'hairStyle', label: 'Hair style', options: ['buzz cut', 'fade', 'braids', 'locs', 'afro', 'cornrows', 'undercut', 'long straight', 'ponytail', 'spiky', 'mohawk', 'bald', 'curly'] },
  { key: 'hairColour', label: 'Hair colour', options: ['black', 'dark brown', 'blonde', 'red', 'white', 'silver', 'neon blue', 'crimson'] },
  { key: 'eyes', label: 'Eyes', options: ['brown', 'hazel', 'green', 'blue', 'grey', 'glowing', 'heterochromia', 'cybernetic optics', 'visor'] },
  { key: 'expression', label: 'Default expression', options: ['neutral', 'confident smirk', 'determined', 'calm', 'angry', 'joyful', 'menacing', 'tired', 'mysterious'] },
];

export const MARKINGS = ['scar over eye', 'facial scar', 'sleeve tattoo', 'neck tattoo', 'face tattoo', 'freckles', 'war paint', 'birthmark'];
export const MODIFICATIONS = ['half mask', 'full mask', 'respirator', 'prosthetic arm', 'prosthetic leg', 'cybernetic eye', 'cybernetic jaw', 'neural implant', 'exoskeleton frame'];

/** Individual garment slots so users pick pieces, not whole outfits. */
export const GARMENT_SLOTS = [
  { slot: 'top', label: 'Top', items: ['oversized hoodie', 'graphic T-shirt', 'tank top', 'long-sleeve tee', 'turtleneck', 'tactical shirt'] },
  { slot: 'outerwear', label: 'Outerwear', items: ['bomber jacket', 'puffer jacket', 'leather jacket', 'technical shell jacket', 'trench coat', 'varsity jacket', 'tactical vest'] },
  { slot: 'bottom', label: 'Bottoms', items: ['cargo trousers', 'baggy jeans', 'joggers', 'tactical trousers', 'shorts', 'skirt'] },
  { slot: 'footwear', label: 'Footwear', items: ['sneakers', 'basketball shoes', 'skate shoes', 'combat boots', 'high-top trainers', 'sandals'] },
  { slot: 'headwear', label: 'Headwear', items: ['beanie', 'snapback cap', 'bucket hat', 'hood up', 'tactical helmet', 'motorcycle helmet', 'balaclava'] },
  { slot: 'accessories', label: 'Accessories', items: ['chain necklace', 'rings', 'earrings', 'watch', 'sunglasses', 'gloves', 'backpack', 'crossbody bag', 'belt with pouches'] },
];

export const EQUIPMENT_CATEGORIES = [
  { category: 'traditional', label: 'Traditional', items: ['longsword', 'katana', 'dagger', 'bow', 'staff', 'spear', 'shield'] },
  { category: 'fantasy', label: 'Fantasy', items: ['runic blade', 'spell tome', 'crystal staff', 'enchanted gauntlet', 'bone armour'] },
  { category: 'tactical', label: 'Tactical', items: ['plate carrier', 'knee pads', 'respirator', 'radio headset', 'tactical gloves', 'utility belt'] },
  { category: 'futuristic', label: 'Futuristic', items: ['energy blade', 'mechanical arm', 'exoskeleton', 'cybernetic implant', 'holo visor', 'jetpack', 'smart gauntlet'] },
];

export const PRESENTATIONS = [
  { id: 'full-body-hero', name: 'Full-body hero', framing: 'full body, centred heroic stance, plain backdrop' },
  { id: 'portrait', name: 'Portrait', framing: 'head and shoulders portrait, eye-level' },
  { id: 'cinematic-action', name: 'Cinematic action', framing: 'dynamic action shot, motion, dramatic angle' },
  { id: 'editorial-asymmetric', name: 'Editorial asymmetric', framing: 'off-centre subject with generous negative space, editorial layout' },
  { id: 'minimalist', name: 'Minimalist', framing: 'single subject on a flat background, minimal props' },
  { id: 'graphic-novel', name: 'Graphic novel', framing: 'comic panel composition with dramatic crop' },
  { id: 'dossier', name: 'Character dossier', framing: 'character sheet with front view, side view and detail callouts' },
];

export const POSES = ['standing relaxed', 'arms crossed', 'hands in pockets', 'crouching', 'walking towards camera', 'mid-jump', 'fighting stance', 'sitting', 'looking over shoulder', 'weapon ready'];
export const CAMERA_ANGLES = ['eye level', 'low angle', 'high angle', 'three-quarter', 'profile', 'over the shoulder'];

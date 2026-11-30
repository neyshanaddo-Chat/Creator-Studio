/**
 * Built-in art direction presets. Each style is structured data, compiled into prompts by
 * services/promptCompiler.js. Franchise names are never used: styles describe broad visual
 * traits, not specific productions or artists.
 */
const S = (id, name, category, description, d, substyles = []) => ({ id, name, category, description, definition: d, substyles });
const sub = (id, name, description, overrides) => ({ id, name, description, overrides });

export const ART_STYLES = [
  S('classic-anime', 'Classic anime', 'anime', 'Hand-drawn cel animation look with bold outlines and flat colour fills.', {
    visual: 'cel-animated illustration, expressive large eyes, clean silhouettes',
    colour: 'flat cel fills with one hard shadow tone, slightly muted film palette',
    linework: 'confident uniform ink lines, tapered at ends', shading: 'two-tone cel shading with hard edges',
    lighting: 'simple key light, occasional rim highlight', texture: 'subtle film grain, painted backgrounds',
    composition: 'clear staging, dynamic three-quarter angles', typography: 'bold display katakana-inspired title cards',
    proportions: 'stylised, 6 to 7 heads tall, small nose and mouth', materials: 'simplified, shine shown as graphic shapes',
    background: 'hand-painted watercolour-like backgrounds', animation: 'limited animation, held poses, speed lines',
    useCases: ['character art', 'key visuals', 'posters'],
  }, [
    sub('hand-drawn', 'Classic hand-drawn', 'Traditional cel texture and painted skies.', { texture: 'visible paint and paper texture' }),
    sub('modern-clean', 'Modern clean', 'Crisp digital lines and bright colour.', { linework: 'thin crisp digital lines', colour: 'bright saturated digital palette' }),
    sub('dark', 'Dark', 'Moody palette, heavy shadows.', { colour: 'desaturated palette with deep shadows', lighting: 'low-key dramatic lighting' }),
    sub('cinematic', 'Cinematic', 'Film-like lighting and lens effects.', { lighting: 'cinematic volumetric light, lens flares', composition: 'widescreen framing' }),
    sub('manga', 'Manga-inspired', 'Black-and-white screentone look.', { colour: 'monochrome ink with screentones', shading: 'screentone hatching' }),
  ]),
  S('cinematic-anime', 'Modern cinematic anime', 'anime', 'High-budget anime film look with detailed lighting and atmosphere.', {
    visual: 'detailed anime rendering with cinematic depth', colour: 'rich gradients, glowing highlights',
    linework: 'fine coloured lines that soften in light', shading: 'soft multi-tone shading with bloom',
    lighting: 'volumetric god rays, strong rim light, atmospheric haze', texture: 'smooth with particle effects',
    composition: 'wide cinematic framing, depth layers', typography: 'minimal elegant title type',
    proportions: 'realistic-leaning anime proportions', materials: 'detailed reflections on metal and fabric',
    background: 'photo-detailed painted environments', animation: 'fluid full animation with camera moves',
    useCases: ['key art', 'cinematics', 'wallpapers'],
  }, [
    sub('sky-drama', 'Sky drama', 'Expansive skies and light.', { background: 'towering clouds and luminous skies' }),
    sub('neon-night', 'Neon night', 'City at night with neon glow.', { lighting: 'neon signage glow and reflections on wet streets' }),
  ]),
  S('adventure-cartoon', 'Adventure-inspired cartoon', 'cartoon', 'Bold, friendly adventure cartoon with simple geometric shapes.', {
    visual: 'rounded geometric shapes, playful exaggeration', colour: 'bright flat colours with limited palette',
    linework: 'thick even outlines', shading: 'minimal or no shading', lighting: 'flat, even lighting',
    texture: 'clean flat fills', composition: 'clear readable silhouettes, centred action', typography: 'chunky rounded display type',
    proportions: 'large heads, noodle limbs, highly stylised', materials: 'simplified flat materials',
    background: 'simple painted backgrounds with stylised shapes', animation: 'snappy squash and stretch',
    useCases: ['characters', 'kids media', 'merch'],
  }),
  S('western-superhero', 'Modern Western superhero animation', 'cartoon', 'Angular, dynamic action animation with strong shapes and dramatic shadows.', {
    visual: 'angular shapes, heroic poses, strong graphic design', colour: 'bold primaries with dark shadow shapes',
    linework: 'sharp angular lines with thick-thin variation', shading: 'block shadows as graphic shapes',
    lighting: 'dramatic rim and under lighting', texture: 'clean with occasional halftone', composition: 'low heroic angles, diagonal action lines',
    typography: 'bold condensed sans', proportions: 'heroic 8 to 9 heads, broad shoulders, tapered waists',
    materials: 'graphic speculars on suits and armour', background: 'stylised cityscapes, simplified geometry', animation: 'fast action, impact frames',
    useCases: ['action characters', 'posters', 'intros'],
  }),
  S('mature-western', 'Mature Western animation', 'cartoon', 'Grounded adult animation with naturalistic proportions and moody colour.', {
    visual: 'grounded character design, subtle acting', colour: 'muted naturalistic palette, accent colour pops',
    linework: 'thin restrained lines', shading: 'soft painterly shading', lighting: 'naturalistic motivated lighting',
    texture: 'painterly brush texture', composition: 'cinematic restrained framing', typography: 'clean serif or understated sans',
    proportions: 'realistic proportions with slight stylisation', materials: 'believable materials, simplified', background: 'atmospheric painted backgrounds',
    animation: 'subtle acting, weighty motion', useCases: ['dramatic characters', 'mature stories'],
  }),
  S('graphic-novel', 'Graphic novel', 'comic', 'Moody inked illustration with heavy blacks and limited colour.', {
    visual: 'heavy chiaroscuro inks, cinematic panels', colour: 'limited palette, spot colour accents',
    linework: 'brush inks with expressive weight', shading: 'solid blacks and cross-hatching', lighting: 'high contrast noir lighting',
    texture: 'paper grain, ink splatter', composition: 'panel-driven, dramatic crops', typography: 'hand-lettered captions',
    proportions: 'realistic, slightly elongated', materials: 'materials suggested through ink texture', background: 'shadow-heavy simplified backgrounds',
    animation: 'motion comic parallax', useCases: ['covers', 'story art', 'dossiers'],
  }, [sub('noir', 'Noir', 'Black, white and one accent.', { colour: 'black and white with a single red accent' })]),
  S('comic-book', 'Traditional comic book', 'comic', 'Classic printed comic look with halftones and bold colour.', {
    visual: 'bold inks, dynamic action', colour: 'four-colour print primaries', linework: 'confident inks with feathering',
    shading: 'halftone dots and hatching', lighting: 'graphic high-contrast light', texture: 'Ben-Day dots, newsprint',
    composition: 'dynamic diagonals, foreshortening', typography: 'hand-lettered balloons, bold sound effects',
    proportions: 'idealised heroic', materials: 'graphic shine marks', background: 'speed lines and burst backgrounds', animation: 'panel-to-panel',
    useCases: ['covers', 'action shots', 'merch'],
  }),
  S('cyberpunk-realism', 'Cyberpunk realism', 'realism', 'Photoreal near-future with neon, rain and tech-wear.', {
    visual: 'high-detail realistic rendering, dense urban tech', colour: 'teal and magenta neon against deep shadow',
    linework: 'none, fully rendered', shading: 'physically based', lighting: 'neon practicals, wet reflections, volumetric fog',
    texture: 'grime, scratched metal, holographic overlays', composition: 'tight framing, layered foreground clutter', typography: 'monospaced HUD and glitch type',
    proportions: 'realistic', materials: 'carbon fibre, chrome, wet asphalt, LEDs', background: 'megacity streets, signage',
    animation: 'glitch transitions, flicker', useCases: ['character art', 'key art', 'game concepts'],
  }),
  S('tactical-realism', 'Tactical realism', 'realism', 'Grounded military-tech realism with functional gear.', {
    visual: 'realistic gear and silhouettes, functional design', colour: 'muted olive, black, tan with signal accents',
    linework: 'none', shading: 'physically based', lighting: 'overcast or hard sun, practical torch light',
    texture: 'worn fabric, scuffed polymer, dust', composition: 'documentary framing, three-quarter hero', typography: 'stencil and technical sans',
    proportions: 'realistic athletic', materials: 'nylon webbing, Cordura, polymer, steel', background: 'industrial or field environments',
    animation: 'weighty motion', useCases: ['game characters', 'equipment sheets'],
  }),
  S('streetwear-illustration', 'Streetwear illustration', 'illustration', 'Fashion-forward illustration centred on garments and attitude.', {
    visual: 'fashion illustration, bold garments, confident stance', colour: 'brand-driven palette, strong blacks',
    linework: 'clean vector-like contour lines', shading: 'cel shading with fabric folds', lighting: 'studio lighting',
    texture: 'fabric texture details, print graphics', composition: 'full-body hero, asymmetric negative space', typography: 'heavy condensed and graffiti accents',
    proportions: 'elongated fashion proportions', materials: 'cotton, nylon, leather, rubber soles rendered clearly', background: 'flat colour or graphic backdrop',
    animation: 'pose loops', useCases: ['merch', 'drops', 'character lookbooks'],
  }),
  S('dark-fantasy', 'Dark fantasy', 'fantasy', 'Grim, atmospheric fantasy with ornate armour and decay.', {
    visual: 'ornate gothic design, menace and grandeur', colour: 'desaturated blacks and bronzes with ember accents',
    linework: 'painterly', shading: 'deep chiaroscuro', lighting: 'firelight, moonlight, fog',
    texture: 'rust, worn leather, cracked stone', composition: 'imposing low angles, towering scale', typography: 'blackletter or engraved serif',
    proportions: 'realistic to heroic', materials: 'blackened steel, bone, velvet', background: 'ruins, cathedrals, blighted landscapes',
    animation: 'slow heavy motion, embers', useCases: ['characters', 'environments', 'covers'],
  }),
  S('stylised-3d', 'Stylised 3D', '3d', 'Polished stylised 3D render with appealing shapes.', {
    visual: 'appealing stylised 3D characters', colour: 'saturated harmonious palette', linework: 'none',
    shading: 'soft global illumination, subsurface skin', lighting: 'three-point studio lighting', texture: 'hand-painted or soft procedural',
    composition: 'centred hero framing', typography: 'rounded bold sans', proportions: 'exaggerated appealing proportions',
    materials: 'soft plastics, velvet fabric, glossy eyes', background: 'simple gradient or stylised set', animation: 'squash and stretch, bouncy timing',
    useCases: ['mascots', 'game characters', 'animation'],
  }),
  S('photorealism', 'Photorealism', 'realism', 'Indistinguishable from photography.', {
    visual: 'photographic realism', colour: 'natural colour science', linework: 'none', shading: 'physically accurate',
    lighting: 'real-world photographic lighting', texture: 'pore-level detail', composition: 'photographic composition rules',
    typography: 'n/a', proportions: 'realistic', materials: 'physically accurate materials', background: 'real locations or studio',
    animation: 'live-action motion', useCases: ['portraits', 'products', 'fashion'],
  }, [sub('studio', 'Studio portrait', 'Clean studio portrait lighting.', { lighting: 'softbox key, fill and hair light', background: 'seamless studio backdrop' }),
    sub('film', 'Analog film', '35mm film look.', { texture: 'film grain, halation', colour: 'warm analog film colour' })]),
  S('editorial-illustration', 'Editorial illustration', 'illustration', 'Conceptual magazine illustration with clever composition.', {
    visual: 'conceptual metaphor-driven imagery', colour: 'limited curated palette', linework: 'minimal or textured',
    shading: 'flat with grain', lighting: 'graphic', texture: 'risograph grain', composition: 'strong negative space, visual metaphor',
    typography: 'refined serif headlines', proportions: 'simplified', materials: 'abstracted', background: 'flat colour fields',
    animation: 'subtle loops', useCases: ['articles', 'posters', 'covers'],
  }),
  S('minimal-graphic', 'Minimalist graphic design', 'graphic', 'Reduced forms, grid discipline and lots of space.', {
    visual: 'reduced geometric forms', colour: 'one or two colours plus neutral', linework: 'precise geometric strokes',
    shading: 'none', lighting: 'none', texture: 'clean', composition: 'grid-based with generous negative space',
    typography: 'Swiss-style grotesk', proportions: 'geometric', materials: 'flat', background: 'solid colour', animation: 'precise easing',
    useCases: ['logos', 'posters', 'UI'],
  }),
  S('pop-art', 'Pop art', 'graphic', 'Bold saturated colour, halftones and repetition.', {
    visual: 'bold graphic imagery, repetition', colour: 'saturated primaries and complementary clashes', linework: 'thick black outlines',
    shading: 'halftone dots', lighting: 'flat', texture: 'print halftones', composition: 'grid repetition, centred subject',
    typography: 'comic display type', proportions: 'stylised', materials: 'flat glossy', background: 'solid colour blocks', animation: 'colour cycling',
    useCases: ['posters', 'merch', 'social'],
  }),
  S('graffiti', 'Graffiti and street art', 'street', 'Spray paint energy, wildstyle lettering and drips.', {
    visual: 'spray-painted murals, stencil and wildstyle', colour: 'high-energy fluorescents with black outlines',
    linework: 'sprayed outlines with overspray', shading: 'spray fades and highlights', lighting: 'flat daylight on walls',
    texture: 'brick, concrete, drips, paste-up paper', composition: 'wall-filling layered pieces', typography: 'wildstyle and throw-up lettering',
    proportions: 'exaggerated', materials: 'spray paint, stickers, wheatpaste', background: 'urban walls', animation: 'stop-motion paint',
    useCases: ['logos', 'murals', 'album art'],
  }),
  S('vintage-print', 'Vintage print', 'graphic', 'Aged screen print and letterpress look.', {
    visual: 'mid-century print aesthetic', colour: 'limited muted spot inks', linework: 'engraved or woodcut lines',
    shading: 'hatching and spot inks', lighting: 'flat', texture: 'paper aging, misregistration, ink wear',
    composition: 'poster layouts, central emblem', typography: 'slab serif and script', proportions: 'stylised',
    materials: 'printed paper', background: 'paper stock', animation: 'none', useCases: ['posters', 'labels', 'packaging'],
  }),
  S('futuristic-industrial', 'Futuristic industrial', 'sci-fi', 'Heavy machinery sci-fi with hazard markings and utility design.', {
    visual: 'utilitarian sci-fi hardware', colour: 'gunmetal, grey and hazard yellow', linework: 'technical precise',
    shading: 'hard-surface rendering', lighting: 'sodium work lights, sparks', texture: 'panel lines, decals, oil',
    composition: 'scale-heavy framing', typography: 'stencil and industrial sans', proportions: 'bulky armoured',
    materials: 'steel, rubber, hydraulics', background: 'factories, shipyards, mining rigs', animation: 'mechanical weighty motion',
    useCases: ['mechs', 'equipment', 'environments'],
  }),
  S('concept-art', 'Cinematic concept art', 'concept', 'Painterly production concept art with mood and scale.', {
    visual: 'painterly concept rendering', colour: 'mood-driven colour scripts', linework: 'loose painterly edges',
    shading: 'value-driven painting', lighting: 'dramatic atmospheric lighting', texture: 'visible brush strokes, photobash detail',
    composition: 'cinematic thumbnails, strong focal point', typography: 'n/a', proportions: 'realistic',
    materials: 'suggested with confident strokes', background: 'epic environments', animation: 'n/a', useCases: ['environments', 'keyframes', 'pitches'],
  }),
];

/** Option lists used to validate and drive the style editor. */
export const STYLE_FIELDS = ['visual', 'colour', 'linework', 'shading', 'lighting', 'texture', 'composition', 'typography', 'proportions', 'materials', 'background', 'animation'];

-- Creative Studio schema. JSON columns hold structured, editable configuration.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',          -- permissions: member | admin
  preferences TEXT NOT NULL DEFAULT '{}',
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  workspaces TEXT NOT NULL DEFAULT '[]',
  brief TEXT NOT NULL DEFAULT '{}',
  style_refs TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',        -- active | archived
  favorite INTEGER NOT NULL DEFAULT 0,
  duplicated_from TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id, updated_at);

-- Stored binary files. De-duplicated per owner by content hash.
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(owner_id, sha256)
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  workspace TEXT NOT NULL DEFAULT 'library',     -- originating workspace
  tags TEXT NOT NULL DEFAULT '[]',
  metadata TEXT NOT NULL DEFAULT '{}',
  current_version INTEGER NOT NULL DEFAULT 1,
  favorite INTEGER NOT NULL DEFAULT 0,
  approved INTEGER NOT NULL DEFAULT 0,
  duplicated_from TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_assets_owner ON assets(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id);

-- Every change to an asset creates a new row; originals are never overwritten.
CREATE TABLE IF NOT EXISTS asset_versions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  file_id TEXT REFERENCES files(id),
  preview_file_id TEXT REFERENCES files(id),
  source TEXT,                                   -- editable source data (JSON) when the asset is structured
  changes TEXT NOT NULL DEFAULT '',
  parent_version INTEGER,
  generation_id TEXT,
  is_variation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(asset_id, version_number)
);

-- Snapshots of structured entities (projects, characters, brands).
CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,                     -- project | character | brand
  entity_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  changes TEXT NOT NULL DEFAULT '',
  original_ref TEXT,                             -- version this one was restored or branched from
  label TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(entity_type, entity_id, version_number)
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'human',
  description TEXT NOT NULL DEFAULT '',
  personality TEXT NOT NULL DEFAULT '',
  history TEXT NOT NULL DEFAULT '',
  appearance TEXT NOT NULL DEFAULT '{}',
  clothing TEXT NOT NULL DEFAULT '[]',
  equipment TEXT NOT NULL DEFAULT '[]',
  presentation TEXT NOT NULL DEFAULT '{}',
  style TEXT NOT NULL DEFAULT '{}',              -- { styleId, substyleId, influences[] }
  palette TEXT NOT NULL DEFAULT '{}',            -- { paletteId, colors{primary,...} }
  locked_features TEXT NOT NULL DEFAULT '[]',    -- consistency anchors
  current_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_characters_project ON characters(project_id);

CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  logo_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  colors TEXT NOT NULL DEFAULT '{}',
  typography TEXT NOT NULL DEFAULT '{}',
  visual_style TEXT NOT NULL DEFAULT '{}',
  graphic_elements TEXT NOT NULL DEFAULT '[]',
  guidelines TEXT NOT NULL DEFAULT '',
  current_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_brands_project ON brands(project_id);

-- Assets linked to an identity: references, artwork, approved finals, logos.
CREATE TABLE IF NOT EXISTS identity_assets (
  identity_type TEXT NOT NULL,                   -- character | brand
  identity_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  role TEXT NOT NULL,                            -- reference | artwork | approved | logo | element
  created_at TEXT NOT NULL,
  PRIMARY KEY (identity_type, identity_id, asset_id, role)
);

CREATE TABLE IF NOT EXISTS styles (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE, -- NULL = built-in
  parent_id TEXT REFERENCES styles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  definition TEXT NOT NULL,                      -- structured preset (see catalog/styles.js)
  influences TEXT NOT NULL DEFAULT '[]',         -- combined styles: [{styleId, weight}]
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS palettes (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  colors TEXT NOT NULL,                          -- { primary, secondary, accent, neutral, extra[] }
  adjustments TEXT NOT NULL DEFAULT '{}',        -- { saturation, brightness, contrast }
  finish TEXT NOT NULL DEFAULT 'matte',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS generations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  workspace TEXT NOT NULL,
  task TEXT NOT NULL,                            -- text-to-image | image-edit | text ...
  provider TEXT,
  model TEXT,
  input TEXT NOT NULL,
  compiled_prompt TEXT,
  subject_type TEXT,                             -- character | brand | asset
  subject_id TEXT,
  status TEXT NOT NULL,                          -- pending | processing | completed | failed | cancelled
  output_asset_ids TEXT NOT NULL DEFAULT '[]',
  output_text TEXT,
  cost TEXT,                                     -- { amount, currency, basis, usage }
  error TEXT,                                    -- { code, message, action }
  created_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_generations_owner ON generations(owner_id, created_at);

CREATE TABLE IF NOT EXISTS exports (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  subject_type TEXT NOT NULL,                    -- asset | character | brand | project
  subject_id TEXT NOT NULL,
  format TEXT NOT NULL,
  file_id TEXT REFERENCES files(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exports_owner ON exports(owner_id, created_at);

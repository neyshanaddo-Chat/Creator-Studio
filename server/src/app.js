import express from 'express';
import { existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db/db.js';
import { LocalDiskStorage } from './lib/storage.js';
import { parseCookies, SESSION_COOKIE, securityHeaders, requireClientHeader, errorHandler } from './lib/http.js';
import { authService } from './services/auth.js';
import { versionService } from './services/versions.js';
import { projectService } from './services/projects.js';
import { assetService } from './services/assets.js';
import { identityService } from './services/identities.js';
import { libraryService, seedLibrary } from './services/library.js';
import { generationService } from './services/generations.js';
import { exportService } from './services/exports.js';
import { designService } from './services/designs.js';
import { websiteService } from './services/websites.js';
import { appDesignService } from './services/appDesigns.js';
import { musicService } from './services/music.js';
import { videoService } from './services/videos.js';
import { photoService } from './services/photos.js';
import { campaignService } from './services/campaigns.js';
import { gameService } from './services/games.js';
import { createRegistry } from './providers/registry.js';
import { seedTemplates } from './catalog/templates.js';
import { apiRouter } from './routes/index.js';

const here = dirname(fileURLToPath(import.meta.url));

export function defaultLog(level, msg, err) {
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${msg}`;
  if (level === 'error') console.error(line, err?.stack ?? err ?? '');
  else if (process.env.NODE_ENV !== 'test') console.log(line, err?.message ?? '');
}

/** Wires services together. Exported separately so tests and a future assistant can use them directly. */
export function createServices({ env = process.env, dbFile, dataDir, providers, log = defaultLog } = {}) {
  const dir = resolve(dataDir ?? env.DATA_DIR ?? './data');
  const db = openDatabase(dbFile ?? join(dir, 'creative-studio.db'));
  const storage = new LocalDiskStorage(join(dir, 'files'));
  seedLibrary(db);
  seedTemplates(db);

  const registry = createRegistry(env, providers);
  const versions = versionService(db);
  const auth = authService(db);
  const projects = projectService(db, { versions });
  const assets = assetService(db, { storage, projects });
  const identities = identityService(db, { versions, projects, assets });
  const library = libraryService(db);
  const generations = generationService(db, { registry, assets, projects, identities, env, log });
  const designs = designService(db, { assets, identities });
  const websites = websiteService(db, { assets, identities, generations });
  generations.registerHandler('website-page', (ownerId, g, result) => websites.applyGeneratedPage(ownerId, g, result));
  const appDesigns = appDesignService(db, { assets, identities, generations });
  generations.registerHandler('app-screen', (ownerId, g, result) => appDesigns.applyGeneratedScreen(ownerId, g, result));
  const music = musicService(db, { assets, generations });
  generations.registerHandler('music-attach', (ownerId, g, result, outputIds) => music.attachGenerated(ownerId, g, result, outputIds));
  const videos = videoService(db, { assets, generations, identities });
  generations.registerHandler('video-attach', (ownerId, g, result, outputIds) => videos.attachGenerated(ownerId, g, result, outputIds));
  const photos = photoService(db, { assets, generations, identities });
  generations.registerHandler('photo-attach', (ownerId, g, result, outputIds) => photos.attachGenerated(ownerId, g, result, outputIds));
  const campaigns = campaignService(db, { assets, generations, identities, designs, websites, videos, music, photos });
  generations.registerHandler('campaign-attach', (ownerId, g, result, outputIds) => campaigns.attachGenerated(ownerId, g, result, outputIds));
  const games = gameService(db, { assets, generations });
  generations.registerHandler('game-attach', (ownerId, g, result, outputIds) => games.attachGenerated(ownerId, g, result, outputIds));
  const exportsSvc = exportService(db, { assets, identities, projects, library, storage, versions, designs, websites, appDesigns, music, videos, photos, campaigns, games });
  generations.recoverInterrupted();
  auth.purgeExpired();
  return { db, storage, registry, versions, auth, projects, assets, identities, library, generations, designs, websites, appDesigns, music, videos, photos, campaigns, games, exports: exportsSvc };
}

export function createApp(options = {}) {
  const env = options.env ?? process.env;
  const log = options.log ?? defaultLog;
  const services = createServices({ ...options, env, log });
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY === '1' ? 1 : false);
  app.use(securityHeaders);

  app.use('/api', (req, res, next) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    req.sessionToken = token;
    req.user = services.auth.userForToken(token);
    res.setHeader('Cache-Control', 'no-store');
    next();
  }, requireClientHeader, apiRouter(services, { secureCookies: env.NODE_ENV === 'production' }));

  // Serve the built client in production.
  const clientDist = resolve(options.clientDist ?? join(here, '../../client/dist'));
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(join(clientDist, 'index.html')));
  }
  app.use(errorHandler(log));
  return { app, services };
}

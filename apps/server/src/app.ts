/**
 * HTTP application. Built from explicit dependencies so tests can create isolated instances.
 */
import { existsSync } from 'node:fs';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { requireAdmin, requireUser, originCheck, sessionMiddleware, type AppEnv } from './auth/session';
import type { AppConfig } from './config';
import type { AppDb } from './db';
import { HttpError } from './lib/http';
import { appVersion } from './lib/version';
import { HomebrewIndex } from './reference/homebrew-index';
import type { IndexDb } from './reference/index-db';
import { ReferenceService } from './reference/service';
import { authRoutes } from './routes/auth';
import { activityRoutes } from './routes/activity';
import { campaignRoutes } from './routes/campaigns';
import { characterRoutes } from './routes/characters';
import { imageRoutes } from './routes/images';
import { policyFromQuery, referenceRoutes } from './routes/reference';
import { CampaignService } from './services/campaigns';
import { CharacterService } from './services/characters';
import { HomebrewService } from './services/homebrew';
import { PageIndexer } from './services/page-index';
import { PageService } from './services/pages';
import { PropertyService } from './services/properties';
import { UploadService } from './services/uploads';
import { PageSearchIndex } from './reference/page-search';
import { uploadRoutes } from './routes/uploads';
import { homebrewRoutes } from './routes/homebrew';
import { HomebrewTransfer } from './homebrew/transfer';
import { templateRoutes } from './routes/templates';
import { playRoutes } from './routes/play';
import { eventRoutes } from './routes/events';
import { InMemoryCampaignEventBus } from './services/event-bus';
import { EventStreamHub } from './services/event-streams';
import { PageUpdatedService } from './services/page-updated';
import { RevealService } from './services/reveal';
import { inviteRoutes } from './routes/invites';
import { EncounterService } from './services/encounters';
import { InventoryService } from './services/inventory';
import { TrackerService } from './services/trackers';
import { VisibilityService } from './services/visibility';
import { CampaignTransfer } from './services/campaign-transfer';
import { EditionMigration } from './services/migration';
import { TemplateService } from './services/templates';
import { ApiTokenService } from './services/api-tokens';
import { tokenRoutes } from './routes/tokens';
import { adminRoutes } from './routes/admin';
import { backupRoutes } from './routes/backups';
import { BackupScheduler } from './services/backup-scheduler';
import { HistoryPruner } from './services/history-pruner';
import { PageHistoryService } from './services/page-history';
import { ActivityService } from './services/activity';
import { TrashPurger } from './services/trash-purger';
import { BackupService } from './services/backups';
import { UserAdminService } from './services/users';
import { mcpRoutes } from './mcp/route';

/** `/api/admin/backups/<name>` (the zip download), whatever the name. */
const isBackupDownload = (path: string) => /^\/api\/admin\/backups\/[^/]+$/.test(path);

export interface AppDeps {
  config: AppConfig;
  indexDb: IndexDb;
  db: AppDb;
}

export function createServices({ indexDb, db, config }: AppDeps) {
  const reference = new ReferenceService(indexDb);
  const homebrewIndex = new HomebrewIndex(indexDb);
  // The character content cache (loaded from the same index) is invalidated by the same reload hook
  let invalidateCharacterContent = () => {};
  const reload = () => {
    reference.reloadSources();
    invalidateCharacterContent();
  };
  const campaigns = new CampaignService(db, homebrewIndex, reload);
  const properties = new PropertyService(db);
  const pageSearch = new PageSearchIndex(indexDb);
  const pages = new PageService(db, properties, new PageIndexer(db, pageSearch), config.history);
  // The page index keeps pageLink property links; a definition's lifecycle changes must reindex the pages holding its values
  properties.onLinksChanged((campaignId, defIds) => pages.reindexWithDef(campaignId, defIds));
  const homebrew = new HomebrewService(db, homebrewIndex, indexDb, reload);
  const uploads = new UploadService(db, config.uploadsDir);
  const homebrewTransfer = new HomebrewTransfer(db, homebrew);
  const templates = new TemplateService(db, pages, properties, campaigns, reference);
  const encounters = new EncounterService(db, pages, reference);
  const trackers = new TrackerService(db, encounters, pages);
  const inventory = new InventoryService(db, reference);
  const visibility = new VisibilityService(db);
  // Reveal events (docs/design/reveal.md): committed page writes -> per-player detector -> bus -> open streams.
  // `page-updated` publishes from the same committed flush for every page write (N2.4, D62): sheet writes keep
  // their visible-player audience (C0.4 §5), regular edits are GM-only.
  const eventBus = new InMemoryCampaignEventBus();
  const reveal = new RevealService(db, visibility, eventBus);
  const pageUpdated = new PageUpdatedService({ db, visibility, bus: eventBus });
  // `inventory` joins the character service's deps in C2.3: creation, build edits and level-ups grant the chosen
  // starting equipment and gold through the same service the loot blocks write with (one source of equipment).
  const characters = new CharacterService(db, indexDb, { pages, visibility, inventory });
  invalidateCharacterContent = () => characters.invalidate();
  pages.onCommitted = (changes) => {
    reveal.handle(changes);
    pageUpdated.handleCommitted(changes);
  };
  const eventStreams = new EventStreamHub(
    { db, campaigns, visibility, bus: eventBus },
    { global: config.eventsMaxConnections, perCampaign: config.eventsMaxPerCampaign },
    config.eventsHeartbeatMs,
  );
  const transfer = new CampaignTransfer(db, indexDb, { campaigns, pages, properties, templates, homebrew, homebrewTransfer, uploads });
  const migration = new EditionMigration(db, indexDb, { campaigns, pages, properties });
  const apiTokens = new ApiTokenService(db);
  const userAdmin = new UserAdminService(db);
  // Constructed once: validates BACKUP_DIR (throws on an invalid one, so the server refuses to start) and clears old leftovers
  // Test seam, ignored in production: with CN_TEST_BACKUP_HOLD_FILE set, a backup pauses before its snapshot until that file exists
  const holdFile = config.isProduction ? undefined : process.env.CN_TEST_BACKUP_HOLD_FILE;
  const hooks = holdFile
    ? { beforeSnapshot: async () => { while (!existsSync(holdFile)) await new Promise<void>((r) => setTimeout(r, 25)); } }
    : undefined;
  const backups = new BackupService({ db, config, hooks });
  // Built here, started by main.ts (off unless BACKUP_EVERY_HOURS is set)
  const backupScheduler = new BackupScheduler({ service: backups, config });
  const trashPurger = new TrashPurger({ pages, templates, properties, backups, config });
  const historyPruner = new HistoryPruner({ db, backups, config });
  const pageHistory = new PageHistoryService(db, pages, properties);
  const activity = new ActivityService(db);
  return { eventBus, eventStreams, pageHistory, activity, backups, backupScheduler, trashPurger, historyPruner, userAdmin, apiTokens, visibility, transfer, migration, reference, homebrewIndex, campaigns, characters, pages, homebrew, homebrewTransfer, properties, pageSearch, uploads, templates, encounters, trackers, inventory };
}

export type Services = ReturnType<typeof createServices>;

export function createApp(deps: AppDeps, services: Services = createServices(deps)) {
  const { config, db } = deps;
  const { reference, campaigns, homebrew } = services;
  const app = new Hono<AppEnv>();

  const headerOptions = (referrerPolicy: 'same-origin' | 'no-referrer') =>
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
      crossOriginResourcePolicy: 'same-origin',
      referrerPolicy,
    });
  const standardHeaders = headerOptions('same-origin');
  const downloadHeaders = headerOptions('no-referrer');
  // A backup download says Referrer-Policy: no-referrer (secureHeaders would overwrite a header set by the route)
  app.use('*', (c, next) => (isBackupDownload(c.req.path) ? downloadHeaders(c, next) : standardHeaders(c, next)));
  // Event streams must not be compressed: gzip buffers, so updates would arrive late
  const compressed = compress();
  // ... and neither must backup zips: deflating a zip wastes CPU, and a multi-gigabyte body must stay a plain stream
  app.use('/api/*', (c, next) => (c.req.path.endsWith('/events') || isBackupDownload(c.req.path) ? next() : compressed(c, next)));
  app.use('*', sessionMiddleware(db, config.secureCookies));
  app.use('/api/*', originCheck([config.publicUrl]));

  app.get('/api/health', (c) => c.json({ ok: true, version: appVersion() }));
  app.route('/api/auth/tokens', tokenRoutes(services.apiTokens));
  app.route('/api/auth', authRoutes(db, { secureCookies: config.secureCookies, trustProxy: config.trustProxy, invites: campaigns }));
  app.route('/api/invites', inviteRoutes(campaigns));
  app.use('/api/admin/*', requireAdmin);
  app.route('/api/admin/backups', backupRoutes(services.backups, services.userAdmin, { trustProxy: config.trustProxy, schedule: () => services.backupScheduler.info() }));
  app.route('/api/admin/users', adminRoutes(services.userAdmin, { publicUrl: config.publicUrl, trustProxy: config.trustProxy }));

  // Everything below requires a signed-in user
  app.use('/api/reference/*', requireUser);
  app.use('/img/*', requireUser);
  app.route(
    '/api/reference',
    referenceRoutes(reference, (c) => {
      const campaignId = c.req.query('campaignId');
      const user = c.get('user')!.id;
      // Outside a campaign: the preview rules plus the homebrew this user can see
      return campaignId ? campaigns.policy(campaignId, user) : policyFromQuery(c.req.query(), homebrew.viewableJsonIds(user));
    }),
  );
  app.use('/api/templates/*', requireUser);
  app.route('/api/templates', templateRoutes(services.templates));
  app.use('/api/homebrew/*', requireUser);
  app.route('/api/homebrew', homebrewRoutes(services, services.homebrewTransfer));
  app.route('/api/campaigns', campaignRoutes(services));
  app.route('/api/campaigns', activityRoutes(services));
  app.route('/api/campaigns', playRoutes(services));
  app.route('/api/campaigns', eventRoutes(services));
  app.route('/api/campaigns', characterRoutes({ campaigns: services.campaigns, characters: services.characters, visibility: services.visibility }));
  app.use('/api/uploads/*', requireUser);
  app.route('/api/uploads', uploadRoutes(services));
  app.route('/img', imageRoutes(config.fivetoolsImgPath));
  // AI assistants (MCP): tools that call the routes above in-process, as the token's user
  app.route('/mcp', mcpRoutes({ app, tokens: services.apiTokens, publicUrl: config.publicUrl }));

  app.notFound((c) => (c.req.path.startsWith('/api/') ? c.json({ error: 'Not found' }, 404) : c.text('Not found', 404)));
  app.onError((err, c) => {
    if (err instanceof HttpError) {
      if (err.retryAfterSec) c.header('Retry-After', String(err.retryAfterSec));
      return c.json({ error: err.message, ...(err.details ? { details: err.details } : {}) }, err.status);
    }
    if ('status' in err && typeof err.status === 'number' && err.status < 500) return c.json({ error: err.message }, err.status as 400);
    console.error(err);
    return c.json({ error: 'Internal error' }, 500);
  });

  return { app, services };
}

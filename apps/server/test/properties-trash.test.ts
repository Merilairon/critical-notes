import { eq } from 'drizzle-orm';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pagePropertyValues, propertyDefs } from '../src/db/schema';
import { TRASH_RETENTION_MS, TrashPurger } from '../src/services/trash-purger';
import { createFixture, createSignedInApp, TestClient, type Fixture, type TestApp } from './helpers';

/** Task S2.2: property definitions get the pages-and-templates trash lifecycle (soft delete, restore, permanent delete, 30-day purge). */
let fx: Fixture;
let app: TestApp;
let dm: TestClient;
let player: TestClient;
let services: Awaited<ReturnType<typeof createSignedInApp>>['services'];
let campaignId: string;
const base = () => `/api/campaigns/${campaignId}`;

async function def(label: string, type = 'text') {
  const res = await dm.post(`${base()}/properties`, { label, type });
  expect(res.status).toBe(201);
  return res.body as { id: string; key: string; label: string };
}
async function page(title: string, props?: Record<string, unknown>) {
  const res = await dm.post(`${base()}/pages`, { title, visibility: 'all', ...(props ? { props } : {}) });
  expect(res.status).toBe(201);
  return res.body as { id: string; revision: number };
}
const liveKeys = async () => ((await dm.get(`${base()}/properties`)).body.properties as { key: string }[]).map((p) => p.key);
const trashItems = async () => (await dm.get(`${base()}/properties/trash`)).body.items as { id: string; key: string; label: string; type: string; deletedAt: number }[];
const pageProps = async (id: string, client = dm) => ((await client.get(`${base()}/pages/${id}`)).body.props ?? {}) as Record<string, unknown>;
const row = (id: string) => fx.db.select().from(propertyDefs).where(eq(propertyDefs.id, id)).get();
const valueRows = (defId: string) => fx.db.select().from(pagePropertyValues).where(eq(pagePropertyValues.defId, defId)).all();

beforeAll(async () => {
  fx = await createFixture();
  const signed = await createSignedInApp(fx);
  ({ app, services, client: dm } = signed);
  campaignId = (await dm.post('/api/campaigns', { name: 'Props', ruleset: '2014' })).body.id;
  const inv = await dm.post(`${base()}/invites`, { role: 'player' });
  player = new TestClient(app);
  expect((await player.post('/api/auth/register', { token: inv.body.token, username: 'pat', displayName: 'pat', password: 'a long enough password' })).status).toBe(201);
});
afterAll(() => fx.cleanup());

describe('deleting a definition is a soft delete', () => {
  it('hides the definition and its value from every read path, for the GM and players alike', async () => {
    const weather = await def('Weather');
    const ally = await def('Ally', 'pageLink');
    const target = await page('Target page');
    const home = await page('Home page', { weather: 'Rainy', ally: target.id });
    expect((await pageProps(home.id)).weather).toBe('Rainy');

    expect((await dm.delete(`${base()}/properties/${weather.id}`)).status).toBe(200);
    expect((await dm.delete(`${base()}/properties/${ally.id}`)).status).toBe(200);

    // The definition is gone from every list and every view
    expect(await liveKeys()).not.toContain('weather');
    expect(await pageProps(home.id)).not.toHaveProperty('weather');
    expect(await pageProps(home.id, player)).not.toHaveProperty('weather');
    // The query engine no longer sees the value
    const rows = (await dm.post(`${base()}/query`, { filter: {} })).body.rows as { id: string; props: Record<string, unknown> }[];
    expect(rows.find((r) => r.id === home.id)!.props).not.toHaveProperty('weather');
    const weatherQuery = (await dm.post(`${base()}/query`, { filter: { where: [{ field: 'prop.weather', op: 'notEmpty' }] } })).body.rows as { id: string }[];
    expect(weatherQuery).toEqual([]);
    // A deleted pageLink property leaves no backlink on its target
    const backlinks = (await dm.get(`${base()}/pages/${target.id}/backlinks`)).body.backlinks as { kinds: string[] }[];
    expect(backlinks.every((b) => !b.kinds.includes('property'))).toBe(true);
    // The campaign export carries neither the definitions nor their values
    const exportDoc = async () => {
      const res = await app.request(`http://localhost${base()}/export`, { headers: { cookie: dm.cookie, origin: 'http://localhost', host: 'localhost' } });
      return JSON.parse(new TextDecoder().decode(unzipSync(new Uint8Array(await res.arrayBuffer()))['campaign.json']!)) as {
        propertyDefs: { key: string }[];
        pages: { props: Record<string, unknown> }[];
      };
    };
    const deleted = await exportDoc();
    expect(deleted.propertyDefs.map((d) => d.key)).not.toContain('weather');
    expect(deleted.pages.every((p) => !('weather' in p.props))).toBe(true);
    // But the rows are all still there
    expect(row(weather.id)).toMatchObject({ deletedAt: expect.any(Number) });
    expect(valueRows(weather.id)).toHaveLength(1);
    expect(valueRows(ally.id)).toHaveLength(1);

    // Restore brings everything back on every read path
    expect((await dm.post(`${base()}/properties/${weather.id}/restore`, {})).status).toBe(200);
    expect((await dm.post(`${base()}/properties/${ally.id}/restore`, {})).status).toBe(200);
    expect(await liveKeys()).toEqual(expect.arrayContaining(['weather', 'ally']));
    expect(await pageProps(home.id)).toMatchObject({ weather: 'Rainy', ally: target.id });
    expect(await pageProps(home.id, player)).toMatchObject({ weather: 'Rainy' });
    const back = (await dm.get(`${base()}/pages/${target.id}/backlinks`)).body.backlinks as { kinds: string[] }[];
    expect(back.some((b) => b.kinds.includes('property'))).toBe(true);
    const restored2 = await exportDoc();
    expect(restored2.propertyDefs.map((d) => d.key)).toEqual(expect.arrayContaining(['weather']));
    expect(restored2.pages.some((p) => p.props.weather === 'Rainy')).toBe(true);
  });

  it('refuses edits and deletes for a definition in the trash', async () => {
    const gone = await def('Ghost');
    expect((await dm.delete(`${base()}/properties/${gone.id}`)).status).toBe(200);
    expect((await dm.patch(`${base()}/properties/${gone.id}`, { label: 'Nope' })).status).toBe(404);
    expect((await dm.delete(`${base()}/properties/${gone.id}`)).status).toBe(404);
    expect((await dm.post(`${base()}/properties/${gone.id}/restore`, {})).status).toBe(200); // cleanup
  });
});

describe('the trash listing', () => {
  it('lists deleted definitions newest first, GM only, one campaign at a time', async () => {
    const a = await def('First deleted');
    const b = await def('Second deleted');
    await dm.delete(`${base()}/properties/${a.id}`);
    await new Promise((r) => setTimeout(r, 5));
    await dm.delete(`${base()}/properties/${b.id}`);
    const items = await trashItems();
    expect(items.map((i) => i.id)).toEqual([b.id, a.id]);
    expect(items[0]!).toMatchObject({ key: 'second_deleted', label: 'Second deleted', type: 'text' });
    expect(typeof items[0]!.deletedAt).toBe('number');

    expect((await player.get(`${base()}/properties/trash`)).status).toBe(403);
    // A signed-in user of another campaign learns nothing: the membership check answers 404
    const other = (await dm.post('/api/campaigns', { name: 'Elsewhere', ruleset: '2014' })).body.id;
    const outsider = new TestClient(app);
    const otherInvite = (await dm.post(`/api/campaigns/${other}/invites`, { role: 'player' })).body.token;
    expect((await outsider.post('/api/auth/register', { token: otherInvite, username: 'ora', displayName: 'ora', password: 'a long enough password' })).status).toBe(201);
    expect((await outsider.get(`${base()}/properties/trash`)).status).toBe(404);
    expect((await dm.get(`/api/campaigns/${other}/properties/trash`)).body.items).toEqual([]);
    expect((await dm.post(`/api/campaigns/${other}/properties/${a.id}/restore`, {})).status).toBe(404);

    // cleanup, so later tests start from an empty trash
    for (const it of await trashItems()) await dm.post(`${base()}/properties/${it.id}/restore`, {});
    expect(await trashItems()).toEqual([]);
  });
});

describe('the restore-collision rule (owner decision, 2026-12-15: allow same-key creation, refuse restore)', () => {
  it('allows a new definition with the same key, refuses the restore naming both, and loses nothing', async () => {
    const old = await def('Ledger');
    const holder = await page('Ledger holder', { ledger: 'Old debts' });
    expect((await dm.delete(`${base()}/properties/${old.id}`)).status).toBe(200);

    // A new definition with the same key is allowed
    const renewed = await def('Ledger');
    expect(renewed.key).toBe('ledger');
    expect(await liveKeys()).toEqual(expect.arrayContaining(['ledger']));

    // Restoring the trashed one is refused, naming both labels and the two ways out
    const res = await dm.post(`${base()}/properties/${old.id}/restore`, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Ledger');
    expect(res.body.error).toContain('permanently delete the trashed one');

    // No case lost data: the trashed definition and its values, and the new definition, are all intact
    expect(row(old.id)).toBeDefined();
    expect(valueRows(old.id)).toHaveLength(1);
    expect((await pageProps(holder.id))).not.toHaveProperty('ledger'); // still hidden while deleted
    expect(await liveKeys()).toEqual(expect.arrayContaining(['ledger']));

    // Permanently deleting the trashed one resolves the clash; the new definition keeps working
    expect((await dm.delete(`${base()}/properties/${old.id}/purge`)).status).toBe(200);
    expect(row(old.id)).toBeUndefined();
    expect(valueRows(old.id)).toEqual([]);
    expect((await dm.patch(`${base()}/pages/${holder.id}`, { revision: holder.revision, props: { ledger: 'New accounts' } })).status).toBe(200);
    expect((await pageProps(holder.id)).ledger).toBe('New accounts');
  });

  it('refuses a restore of what is not in the trash', async () => {
    const live = await def('Live one');
    expect((await dm.post(`${base()}/properties/${live.id}/restore`, {})).status).toBe(400);
    expect((await dm.post(`${base()}/properties/nope/restore`, {})).status).toBe(404);
    expect((await dm.delete(`${base()}/properties/nope/purge`)).status).toBe(404);
    expect((await dm.delete(`${base()}/properties/${live.id}/purge`)).status).toBe(400); // only a deleted one can be purged
    expect((await player.post(`${base()}/properties/${live.id}/restore`, {})).status).toBe(403);
    expect((await player.delete(`${base()}/properties/${live.id}/purge`)).status).toBe(403);
  });
});

describe('the permanent delete and the 30-day purge', () => {
  it('purge removes the definition and its values for good', async () => {
    const gone = await def('Purge me');
    const holder = await page('Purge holder', { purge_me: 'Bye' });
    expect(valueRows(gone.id)).toHaveLength(1);
    await dm.delete(`${base()}/properties/${gone.id}`);
    expect((await dm.delete(`${base()}/properties/${gone.id}/purge`)).body).toEqual({ purged: gone.id });
    expect(row(gone.id)).toBeUndefined();
    expect(valueRows(gone.id)).toEqual([]);
    expect((await dm.delete(`${base()}/properties/${gone.id}/purge`)).status).toBe(404);
    expect((await pageProps(holder.id))).not.toHaveProperty('purge_me');
  });

  it('purgeExpired removes only definitions deleted before the cutoff', async () => {
    const old = await def('Ancient');
    await page('Ancient holder', { ancient: 'Dust' });
    await dm.delete(`${base()}/properties/${old.id}`);
    fx.db.update(propertyDefs).set({ deletedAt: Date.now() - TRASH_RETENTION_MS - 1000 }).where(eq(propertyDefs.id, old.id)).run();
    const fresh = await def('Recent');
    await dm.delete(`${base()}/properties/${fresh.id}`);

    expect(services.properties.purgeExpired(Date.now() - TRASH_RETENTION_MS)).toBe(1);
    expect(row(old.id)).toBeUndefined();
    expect(valueRows(old.id)).toEqual([]);
    expect(row(fresh.id)).toBeDefined(); // within the retention
    expect(await trashItems()).toEqual([expect.objectContaining({ id: fresh.id })]);
  });

  it('the purger runs the property purge with the same 30-day rule as pages and templates', () => {
    const log = vi.fn();
    const purges = { pages: vi.fn(() => 1), templates: vi.fn(() => 0), properties: vi.fn(() => 2) };
    const p = new TrashPurger({
      pages: { purgeExpired: purges.pages, newestActivity: () => 0 },
      templates: { purgeExpired: purges.templates, newestActivity: () => 0 },
      properties: { purgeExpired: purges.properties, newestActivity: () => 0 },
      backups: { isRunning: () => false },
      config: { dataDir: '/nonexistent-dir-for-test' },
      log,
    });
    expect(p.runOnce()).toBe(3);
    expect(purges.properties).toHaveBeenCalledWith(expect.any(Number));
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/2 properties deleted more than 30 days ago/));
  });
});

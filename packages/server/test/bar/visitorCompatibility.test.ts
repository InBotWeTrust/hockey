import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { visitorRoutes } from '../../src/bar/visitorRoutes.js';

const catalog = vi.hoisted(() => ({
  revision: 2,
  settings: { products: [
    { id: 'card', kind: 'card' },
    { id: 'messages', kind: 'messages' },
    { id: 'pool-cue-carbon', kind: 'cue' },
  ] },
}));
vi.mock('../../src/bar/visitorService.js', () => ({
  readVisitorSettings: async () => structuredClone(catalog),
  visitorState: async () => ({}),
  visitorTransaction: async (_pool: unknown, _user: unknown, run: (db: unknown, now: number) => unknown) => run({}, 0),
  purchaseVisitorProduct: vi.fn(),
}));

it('does not publish the cue to the old server while migrations run', async () => {
  const migration = await readFile(new URL('../../db/migrations/282_pool_cue.sql', import.meta.url), 'utf8');
  expect(migration).not.toMatch(/update\s+bar_visitor_settings/i);
});

it.each([undefined, '1'])('offers cues only to clients declaring support (%s)', async (capability) => {
  const app = Fastify();
  app.decorate('authenticate', async (req: { user: { id: string } }) => { req.user = { id: 'viewer' }; });
  await app.register(visitorRoutes);
  try {
    const response = await app.inject({ url: '/bar/visitor', headers: capability ? { 'x-hockey-visitor-cues': capability } : {} });
    expect(response.statusCode).toBe(200);
    expect(response.json().settings.products.map((p: { id: string }) => p.id)).toEqual(
      capability ? ['card', 'messages', 'pool-cue-carbon'] : ['card', 'messages'],
    );
    expect(response.json().revision).toBe(2);
  } finally { await app.close(); }
});

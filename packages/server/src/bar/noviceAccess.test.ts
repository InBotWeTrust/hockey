import type { Pool } from 'pg';
import Fastify, { type FastifyRequest } from 'fastify';
import { expect, it, vi } from 'vitest';
import { createDefaultBarLayout } from '@hockey/game-core';
import { registerBarNoviceAccess, noviceBarLayout } from './noviceAccess.js';

it('removes hidden occupants and their names while retaining the five novice hosts and online games', () => {
  const source = createDefaultBarLayout();
  const layout = noviceBarLayout(source);
  expect(layout.slots.map((s) => s.occupantId)).toEqual(
    expect.arrayContaining(['igor', 'grigory', 'oleg', 'veronika', 'daria', 'online']),
  );
  expect(
    layout.slots.some((s) => ['arsenich', 'maria', 'timofey'].includes(s.occupantId ?? '')),
  ).toBe(false);
  expect(JSON.stringify(layout.profiles)).not.toMatch(/Арсенич|Тимофей|Мария/);
  expect(layout.slots.some((s) => s.id === layout.defaultSlotId)).toBe(true);
  expect(source.slots.some((s) => s.occupantId === 'arsenich')).toBe(true);
});
it('guards hidden characters and restricted online games after auth', async () => {
  const app = Fastify();
  let completed = false;
  app.decorate('pg', { query: vi.fn(async () => ({ rows: [{ completed }] })) } as unknown as Pool);
  const auth = async (req: FastifyRequest) => {
    req.user = { id: 'player' };
  };
  registerBarNoviceAccess(app);
  for (const url of [
    '/bar/conversations/:character',
    '/bar/staff-room',
    '/bar/games/computer',
    '/bar/games/queue',
    '/bar/cards/rooms',
    '/bar/games/local-cards',
  ])
    app.post(url, { preHandler: [auth] }, async () => ({ ok: true }));
  await app.ready();
  for (const character of ['arsenich', 'timofey', 'maria', 'elina'])
    expect(
      (await app.inject({ method: 'POST', url: `/bar/conversations/${character}` })).statusCode,
    ).toBe(403);
  for (const character of ['igor', 'grigory', 'oleg', 'veronika', 'daria'])
    expect(
      (await app.inject({ method: 'POST', url: `/bar/conversations/${character}` })).statusCode,
    ).toBe(200);
  expect((await app.inject({ method: 'POST', url: '/bar/staff-room' })).statusCode).toBe(403);
  expect(
    (
      await app.inject({
        method: 'POST',
        url: '/bar/games/computer',
        payload: { character: 'timofey' },
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (await app.inject({ method: 'POST', url: '/bar/games/queue', payload: { kind: 'battleship' } }))
      .statusCode,
  ).toBe(403);
  expect((await app.inject({ method: 'POST', url: '/bar/cards/rooms' })).statusCode).toBe(403);
  expect(
    (await app.inject({ method: 'POST', url: '/bar/games/local-cards', payload: { id: 'old' } }))
      .statusCode,
  ).toBe(403);
  completed = true;
  expect(
    (await app.inject({ method: 'POST', url: '/bar/conversations/arsenich' })).statusCode,
  ).toBe(200);
  await app.close();
});

it('blocks saved NPC matches but preserves human matches and filters old dialogue', async () => {
  const app = Fastify();
  let opponent: string | null = 'arsenich';
  app.decorate('pg', {
    query: vi.fn(async (sql: string) => ({
      rows: sql.includes('bar_game_matches') ? [{ character: opponent }] : [{ completed: false }],
    })),
  } as unknown as Pool);
  registerBarNoviceAccess(app);
  const auth = async (req: FastifyRequest) => {
    req.user = { id: 'player' };
  };
  app.get('/bar/games/matches/:id', { preHandler: [auth] }, async () => ({ ok: true }));
  app.get('/bar/conversations/:character', { preHandler: [auth] }, async () => ({
    greeting: 'Привет',
    turns: [{ assistant: 'Незнакомец – это Арсенич.' }, { assistant: 'Как игра?' }],
  }));
  const url = '/bar/games/matches/11111111-1111-4111-8111-111111111111';
  expect((await app.inject({ url })).statusCode).toBe(403);
  opponent = null;
  expect((await app.inject({ url })).statusCode).toBe(200);
  const response = await app.inject({ url: '/bar/conversations/igor' });
  expect(response.statusCode).toBe(200);
  expect(response.body).not.toContain('Арсенич');
  expect(response.body).toContain('Как игра?');
  expect(response.json().turns).toHaveLength(2);
  await app.close();
});

it('redacts restricted lobby data and rejects direct saved online matches for a novice', async () => {
  const app = Fastify();
  app.decorate('pg', {
    query: vi.fn(async (sql: string) => ({
      rows: sql.includes('bar_game_matches')
        ? [{ character: null, kind: 'checkers' }]
        : [{ completed: false }],
    })),
  } as unknown as Pool);
  registerBarNoviceAccess(app);
  const auth = async (req: FastifyRequest) => {
    req.user = { id: 'player' };
  };
  app.get('/bar/games/lobby', { preHandler: [auth] }, async () => ({
    invites: [{ kind: 'checkers' }, { kind: 'darts' }, { kind: 'battleship' }],
    searching: 'battleship',
    expiresAt: 123,
    matchId: null,
  }));
  app.get('/bar/games/matches/:id', { preHandler: [auth] }, async () => ({ ok: true }));
  app.post('/bar/games/queue', { preHandler: [auth] }, async () => ({ ok: true }));
  expect((await app.inject({ url: '/bar/games/lobby' })).json()).toMatchObject({
    invites: [{ kind: 'darts' }],
    searching: null,
    expiresAt: null,
  });
  expect(
    (await app.inject({ url: '/bar/games/matches/11111111-1111-4111-8111-111111111111' }))
      .statusCode,
  ).toBe(403);
  expect(
    (await app.inject({ method: 'POST', url: '/bar/games/queue', payload: { kind: 'darts' } }))
      .statusCode,
  ).toBe(200);
  expect(
    (await app.inject({ method: 'POST', url: '/bar/games/queue', payload: { kind: 'checkers' } }))
      .statusCode,
  ).toBe(403);
  await app.close();
});

it.each([
  ['/bar/games/invites', 'checkers'],
  ['/bar/games/invites', 'battleship'],
  ['/bar/cards/invites', 'cards'],
  ['/bar/cards/profile-invites', 'cards'],
])('explains a locked recipient before handling %s (%s)', async (url, kind) => {
  const app = Fastify();
  app.decorate('pg', { query: vi.fn(async () => ({ rows: [{ completed: true, allowed: false }] })) } as unknown as Pool);
  registerBarNoviceAccess(app);
  const send = vi.fn(async () => ({ ok: true }));
  app.post(url, { preHandler: async (req) => { req.user = { id: 'sender' }; } }, send);
  try {
    for (const stars of [0, 5]) {
      const response = await app.inject({ method: 'POST', url, payload: {
        userId: '11111111-1111-4111-8111-111111111111', kind, stars,
      } });
      expect(response.statusCode).toBe(403);
      expect(response.json().message).toContain('сопернику');
    }
    expect(send).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});

it('checks rating access before serving cached results', async () => {
  const app = Fastify();
  let completed = false;
  app.decorate('pg', { query: vi.fn(async () => ({ rows: [{ completed }] })) } as unknown as Pool);
  registerBarNoviceAccess(app);
  const cached = vi.fn(async () => ({ rating: [] }));
  app.get('/bar/rating', { preHandler: [async (req) => { req.user = { id: 'player' }; }] }, cached);
  const get = async (scope: string) =>
    (await app.inject({ url: '/bar/rating?season_key=2026-12&scope=' + scope })).statusCode;
  const locked = ['cards', 'checkers', 'battleship'];
  for (const scope of locked) expect(await get(scope)).toBe(403);
  expect(cached).not.toHaveBeenCalled();
  for (const scope of ['darts', 'billiards', 'ochko', 'armwrestling']) expect(await get(scope)).toBe(200);
  completed = true;
  for (const scope of locked) expect(await get(scope)).toBe(200);
  await app.close();
});

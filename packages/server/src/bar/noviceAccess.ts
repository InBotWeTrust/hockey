import { z } from 'zod';
import { noviceContextData, noviceResponseData } from './noviceSpoilers.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { BarLayout } from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { amateurBarGames, assertBarGameAccess } from './gameAccess.js';

declare module 'fastify' {
  interface FastifyRequest {
    barNovice?: boolean;
  }
}
export const hiddenNoviceCharacters = new Set(['arsenich', 'timofey', 'maria', 'elina']);
export async function isBarNovice(app: FastifyInstance, userId: string): Promise<boolean> {
  const { rows } = await app.pg.query<{ completed: boolean }>(
    'select (amateur_onboarding_completed or level >= 2 or amateur_access_preserved) as completed from users where id=$1',
    [userId],
  );
  return rows[0]?.completed !== true;
}
export function registerBarNoviceAccess(app: FastifyInstance) {
  app.decorateRequest('barNovice', false);
  app.addHook('onRoute', (route) => {
    const rating = route.url === '/bar/rating';
    const matchRoute = route.url === '/bar/games/matches/:id';
    const office = ['/bar/staff-room', '/bar/office-presence'].includes(route.url);
    const cards = route.url.startsWith('/bar/cards/');
    const online = [
      '/bar/games/lobby',
      '/bar/games/queue',
      '/bar/games/invites',
      '/bar/games/invites/:id',
    ].includes(route.url);
    if (
      !rating &&
      !matchRoute &&
      !office &&
      !cards &&
      !online &&
      !route.url.startsWith('/bar/conversations/') &&
      !['/bar/games/computer', '/bar/card-history', '/bar/games/local-cards'].includes(route.url)
    )
      return;
    if (route.url.startsWith('/bar/conversations/') || route.url === '/bar/games/lobby') {
      const previous = route.preSerialization
        ? Array.isArray(route.preSerialization)
          ? route.preSerialization
          : [route.preSerialization]
        : [];
      route.preSerialization = [
        ...previous,
        async (request, _reply, payload) => {
          if (!request.barNovice) return payload;
          if (route.url === '/bar/games/lobby') {
            const lobby = payload as {
              invites: Array<{ kind: string }>;
              searching: string | null;
              matchId: string | null;
            };
            if (!Array.isArray(lobby.invites)) return payload;
            return {
              ...lobby,
              invites: lobby.invites.filter((i) => !amateurBarGames.has(i.kind)),
              ...(lobby.searching && amateurBarGames.has(lobby.searching)
                ? { searching: null, expiresAt: null }
                : {}),
            };
          }
          return noviceResponseData(payload);
        },
      ];
    }
    const existing = route.preHandler
      ? Array.isArray(route.preHandler)
        ? route.preHandler
        : [route.preHandler]
      : [];
    route.preHandler = [
      ...existing,
      async (request: FastifyRequest) => {
        request.barNovice = await isBarNovice(app, request.user.id);
        const scope = rating ? (request.query as { scope?: string }).scope : undefined;
        if (request.barNovice && (cards || (scope && amateurBarGames.has(scope))))
          throw new AppError('bar_game_unavailable', 'Доступно со статуса «Любитель»', 403);
        const body = request.body as
          | { kind?: string; userId?: string; action?: string }
          | undefined;
        if (online && body?.kind) {
          if (request.barNovice && amateurBarGames.has(body.kind))
            throw new AppError('bar_game_unavailable', 'Доступно со статуса «Любитель»', 403);
          if (body.userId && z.string().uuid().safeParse(body.userId).success)
            await assertBarGameAccess(app.pg, body.userId, body.kind, 'recipient');
        }
        if (cards && body?.userId && z.string().uuid().safeParse(body.userId).success)
          await assertBarGameAccess(app.pg, body.userId, 'cards', 'recipient');
        let character =
          (request.params as { character?: string })?.character ??
          (request.body as { character?: string })?.character;
        if (request.barNovice && matchRoute) {
          const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
          const { rows } = await app.pg.query<{ character: string | null; kind: string }>(
            'select character,kind from bar_game_matches where id=$1 and (player_a=$2 or player_b=$2)',
            [id, request.user.id],
          );
          character = rows[0]?.character ?? undefined;
          if (amateurBarGames.has(rows[0]?.kind ?? ''))
            throw new AppError('bar_game_unavailable', 'Доступно со статуса «Любитель»', 403);
        }
        if (
          request.barNovice &&
          (office ||
            route.url === '/bar/games/local-cards' ||
            hiddenNoviceCharacters.has(character ?? ''))
        )
          throw new AppError('bar_character_unavailable', 'Этот собеседник пока недоступен.', 403);
      },
    ];
  });
}
export function noviceBarLayout(source: BarLayout): BarLayout {
  const layout = structuredClone(source);
  layout.profiles = noviceContextData(layout.profiles);
  layout.slots = layout.slots.filter((slot) => !hiddenNoviceCharacters.has(slot.occupantId ?? ''));
  for (const id of ['arsenich', 'timofey', 'maria'] as const)
    layout.profiles[id] = { name: '', role: '', description: '', avatar: null, composition: null };
  if (!layout.slots.some((slot) => slot.id === layout.defaultSlotId))
    layout.defaultSlotId = (layout.slots.find((slot) => slot.occupantId === 'igor') ??
      layout.slots[0])!.id;
  return layout;
}

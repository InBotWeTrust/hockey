import {answerSchema,stakeSchema} from './duelStakes.js';
import { searchBarPlayers } from './playerSearch.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { roomHistory, matchHistory } from './durakHistory.js';
import { visitorCharacters } from '@hockey/game-core';
import {
  createParty,
  joinParty,
  inspectParty,
  joinCardRoom,
  readCardRoom,
  commandCardRoom,
  inviteToRoom,
  inviteCardsFromProfile,
} from './durakRooms.js';
import {
  cardLobby,
  queueCards,
  inviteCards,
  respondCards,
  getCardMatch,
  getMariaMatch,
  startMariaMatch,
  tickCardMatches,
} from './durakService.js';
const idSchema = z.object({ id: z.string().uuid() });
const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('play'), cardId: z.string().max(30) }),
  z.object({
    type: z.literal('beat'),
    cardId: z.string().max(30),
    target: z.number().int().min(0).max(5),
  }),
  z.object({ type: z.literal('take') }),
  z.object({ type: z.literal('finish') }),
]);
export const durakRoutes: FastifyPluginAsync<{ backgroundTicksEnabled?: boolean }> = async (app, options) => {
  const auth = { preHandler: [app.authenticate] };
  const mariaAccess = { preHandler: [app.authenticate, async (req: FastifyRequest) => {
    const { rows } = await app.pg.query<{ completed:boolean }>('select (amateur_onboarding_completed or amateur_access_preserved) as completed from users where id=$1',[req.user.id]);
    if (rows[0]?.completed !== true) throw new AppError('bar_character_unavailable','Этот собеседник пока недоступен.',403);
  }] };
  app.get('/bar/cards/matches/:id/history', auth, (req) =>
    matchHistory(app.pg, req.user.id, idSchema.parse(req.params).id, false),
  );
  app.get('/bar/cards/maria/:id/history', mariaAccess, (req) =>
    matchHistory(app.pg, req.user.id, idSchema.parse(req.params).id, true),
  );
  app.post('/bar/cards/maria', mariaAccess, req => startMariaMatch(app.pg, req.user.id));
  app.get('/bar/cards/maria/:id', mariaAccess, req => getMariaMatch(app.pg, req.user.id, idSchema.parse(req.params).id));
  app.post('/bar/cards/maria/:id', mariaAccess, (req) =>
    getMariaMatch(
      app.pg,
      req.user.id,
      idSchema.parse(req.params).id,
      z
        .object({
          revision: z.number().int().nonnegative(),
          action: z.union([action, z.enum(['surrender', 'pause', 'resume'])]),
        })
        .parse(req.body),
    ),
  );
  app.post('/bar/cards/profile-invites', auth, (req) => {
    const body = z.object({ userId: z.string().uuid(), capacity: z.union([z.number().int().min(2).max(6), z.array(z.number().int().min(2).max(6)).min(1).max(5)]) }).strict().parse(req.body);
    return inviteCardsFromProfile(app.pg, req.user.id, body.userId, body.capacity);
  });
  app.post('/bar/cards/parties', auth, (req) => {
    const body = z
      .object({
        capacity: z.number().int().min(2).max(6),
        rematch: z.string().uuid().optional(),
        repeat: z.boolean().default(true),
      })
      .parse(req.body);
    return createParty(app.pg, req.user.id, body.capacity, body.rematch, body.repeat);
  });
  app.get('/bar/cards/parties/:id', auth, (req) =>
    inspectParty(app.pg, req.user.id, idSchema.parse(req.params).id),
  );
  app.post('/bar/cards/parties/:id/join', auth, (req) =>
    joinParty(app.pg, req.user.id, idSchema.parse(req.params).id),
  );
  app.post('/bar/cards/rooms', auth, (req) => {
    const body = z
      .object({
        capacity: z.union([
          z.number().int().min(2).max(6),
          z.array(z.number().int().min(2).max(6)).min(1).max(5),
        ]),
        searching: z.boolean().default(true),
      })
      .parse(req.body);
    return joinCardRoom(app.pg, req.user.id, body.capacity, body.searching);
  });
  app.get('/bar/cards/rooms/:id/history', auth, (req) =>
    roomHistory(
      app.pg,
      req.user.id,
      idSchema.parse(req.params).id,
      z.object({ opponent: z.string().min(1).max(40) }).parse(req.query).opponent,
    ),
  );
  app.get('/bar/cards/rooms/:id', auth, (req) =>
    readCardRoom(app.pg, req.user.id, idSchema.parse(req.params).id),
  );
  app.post('/bar/cards/rooms/:id', auth, (req) => {
    const body = z
      .object({
        revision: z.number().int().nonnegative(),
        command: z.union([
          z.object({ type: z.enum(['fill', 'edit', 'fast']) }),
          z
            .object({
              type: z.literal('bot'),
              character: z.union([z.enum(visitorCharacters), z.literal('random')]),
              replace: z.string().max(40).optional(),
            })
            .transform(({ type, character, replace }) => ({
              type,
              character,
              ...(replace ? { replace } : {}),
            })),
          z.object({ type: z.literal('remove'), seat: z.string().max(40) }),
          z.object({ type: z.literal('open'), open: z.boolean() }),
          z.object({ type: z.literal('stats'), paused: z.boolean() }),
          z.object({ type: z.enum(['leave', 'renew', 'pause', 'propose', 'start', 'ready']) }),
          z.object({
            type: z.literal('move'),
            action: z.union([
              z.object({ type: z.literal('play'), cardId: z.string().max(30) }),
              z.object({
                type: z.literal('beat'),
                cardId: z.string().max(30),
                target: z.number().int().min(0).max(5),
              }),
              z.object({ type: z.literal('take') }),
              z.object({ type: z.literal('pass') }),
            ]),
          }),
        ]),
      })
      .parse(req.body);
    return commandCardRoom(
      app.pg,
      req.user.id,
      idSchema.parse(req.params).id,
      body.revision,
      body.command,
    );
  });
  app.post('/bar/cards/rooms/:id/invites', auth, (req) =>
    inviteToRoom(
      app.pg,
      req.user.id,
      idSchema.parse(req.params).id,
      z.object({ userId: z.string().uuid() }).parse(req.body).userId,
      z.object({ replace: z.string().max(40).optional() }).parse(req.body).replace,
    ),
  );
  app.get('/bar/cards/lobby', auth, (req) => cardLobby(app.pg, req.user.id));
  app.post('/bar/cards/queue', auth, (req) => queueCards(app.pg, req.user.id));
  app.delete('/bar/cards/queue', auth, (req) => queueCards(app.pg, req.user.id, true));
  app.get('/bar/cards/players', auth, async (req) => {
    const { q } = z.object({ q: z.string().trim().max(100).default('') }).parse(req.query);
    return searchBarPlayers(app.pg, req.user.id, q);
  });
  app.post('/bar/cards/invites', auth, (req) => {
    const b=z.object({userId:z.string().uuid(),stars:stakeSchema.optional()}).strict().parse(req.body);
    return inviteCards(app.pg,req.user.id,b.userId,b.stars);
  });
  app.post('/bar/cards/invites/:id', auth, (req) => {
    const b=answerSchema.parse(req.body);
    return respondCards(app.pg,req.user.id,idSchema.parse(req.params).id,b.action,b.stars);
  });
  app.get('/bar/cards/matches/:id', auth, (req) =>
    getCardMatch(app.pg, req.user.id, idSchema.parse(req.params).id,undefined,z.object({preview:z.literal('1').optional()}).parse(req.query).preview==='1'),
  );
  app.post('/bar/cards/matches/:id', auth, (req) =>
    getCardMatch(
      app.pg,
      req.user.id,
      idSchema.parse(req.params).id,
      z
        .object({
          revision: z.number().int().nonnegative(),
          action: z.union([action, z.literal('surrender'), z.literal('ready')]),
        })
        .parse(req.body),
    ),
  );
  if (options.backgroundTicksEnabled === false) return;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void tickCardMatches(app.pg)
      .catch((error) => app.log.warn({ err: error }, 'card deadlines failed'))
      .finally(() => {
        running = false;
      });
  }, 1000);
  timer.unref();
  app.addHook('onClose', async () => {
    clearInterval(timer);
  });
};

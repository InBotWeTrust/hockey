import { counterOffer } from '../duelOffers.js';
import { answerSchema,stakeBalance,stakeSchema } from '../duelStakes.js';
import { readOpponentStats, statsQuery } from './opponentStats.js';
import { cardReactions } from '../cardReactions.js';
import { POOL_REACTIONS } from '@hockey/game-core';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import * as service from './service.js';
const id = z.object({ id: z.string().uuid() });
const kind = z.enum(['darts', 'billiards', 'checkers', 'ochko', 'armwrestling', 'battleship']);
export const computerCharacter = z.enum(['daria', 'veronika', 'arsenich', 'oleg', 'timofey']);
const spin = z
  .object({ x: z.number().finite(), y: z.number().finite() })
  .strict()
  .refine((p) => Math.hypot(p.x, p.y) <= 1)
  .optional();
const point = z.object({ x: z.number().finite(), y: z.number().finite() }).strict();
export const gameAction = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('dart'),
      gesture: z
        .object({
          dx: z.number().finite().min(-3).max(3),
          dy: z.number().finite().min(-3).max(3),
          durationMs: z.number().min(40).max(5000),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('checkers'),
      path: z.array(z.number().int().min(0).max(63)).min(2).max(25),
    })
    .strict(),
  z.object({ type: z.literal('place'), point }).strict(),
  z.object({type:z.literal('pool-cue'),cue:z.enum(['standard','carbon'])}).strict(),
  z
    .object({
      type: z.literal('aim'),
      angle: z
        .number()
        .finite()
        .min(-Math.PI * 4)
        .max(Math.PI * 4),
      power: z.number().min(0.03).max(1),
      spin,
    })
    .strict(),
  z
    .object({
      type: z.literal('shot'),
      angle: z
        .number()
        .finite()
        .min(-Math.PI * 4)
        .max(Math.PI * 4),
      power: z.number().min(0.03).max(1),
      spin,
    })
    .strict(),
  z
    .object({
      type: z.literal('arm-input'),
      seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      supportHeld: z.boolean(),
      support: z.number().finite().min(0).max(1),
      pressing: z.boolean(),
      wrist: z.enum(['straight', 'inside', 'outside']),
    })
    .strict(),
  z
    .object({
      type: z.literal('ochko-hit'),
      seq: z.number().int().positive(),
      round: z.number().int().min(1).max(5).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('ochko-stand'),
      seq: z.number().int().positive(),
      round: z.number().int().min(1).max(5).optional(),
    })
    .strict(),
  z.object({ type: z.literal('ochko-next'), round: z.number().int().min(1).max(5) }).strict(),
  z.object({ type: z.literal('ochko-challenge'), round: z.number().int().min(1).max(5) }).strict(),
  z
    .object({
      type: z.literal('naval-configure'),
      shipId: z.string().max(30),
      x: z.number().int().min(0).max(11),
      y: z.number().int().min(0).max(11),
      vertical: z.boolean(),
    })
    .strict(),
  z.object({type: z.literal('naval-deploy'), shipId: z.string().max(30), seed: z.number().int().min(0).max(4294967295)}).strict(),
  z
    .object({ type: z.literal('naval-shuffle'), seed: z.number().int().min(0).max(4294967295) })
    .strict(),
  z
    .object({
      type: z.literal('naval-attack'),
      x: z.number().int().min(0).max(11),
      y: z.number().int().min(0).max(11),
      salvo: z.boolean(),
      vertical: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal('naval-move'),
      x: z.number().int().min(0).max(11),
      y: z.number().int().min(0).max(11),
    })
    .strict(),
  z.object({ type: z.literal('surrender') }).strict(),
  z.object({ type: z.literal('ready') }).strict(),
  z.object({ type: z.literal('rules-pause'), paused: z.boolean(), stats: z.boolean().optional() }).strict(),
]);
export const barGameRoutes: FastifyPluginAsync<{ backgroundTicksEnabled?: boolean }> = async (app, options) => {
  const auth = { preHandler: [app.authenticate] };
  app.post('/bar/games/ochko/offer', auth, (req) => service.proposeOchkoStake(app.pg, req.user.id));
  app.post('/bar/games/ochko/start', auth, (req) =>
    service.startOchkoStake(
      app.pg,
      req.user.id,
      z
        .object({
          requestId: z.string().uuid(),
          offerId: z.string().uuid(),
          stars: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        })
        .strict()
        .parse(req.body),
    ),
  );
  app.get('/bar/games/stats/:id', auth, (req,reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return readOpponentStats(app.pg, req.user.id, id.parse(req.params).id, statsQuery.parse(req.query));
  });
  app.get('/bar/games/lobby', auth, (req) => service.gameLobby(app.pg, req.user.id));
  app.get('/bar/games/players', auth, (req) =>
    service.searchGamePlayers(
      app.pg,
      req.user.id,
      z.object({ q: z.string().trim().max(100).default('') }).parse(req.query).q,
    ),
  );
  app.post('/bar/games/computer', auth, (req) => {
    const b = z
      .object({
        character: computerCharacter,
        requestId: z.string().uuid(),
        previousId: z.string().uuid().optional(),
      })
      .strict()
      .parse(req.body);
    return service.startComputer(app.pg, req.user.id, b.character, b.requestId, b.previousId);
  });
  app.post('/bar/games/queue', auth, (req) =>
    service.queueGame(app.pg, req.user.id, z.object({ kind }).parse(req.body).kind),
  );
  app.delete('/bar/games/queue', auth, (req) =>
    service.queueGame(app.pg, req.user.id, 'darts', true),
  );
  app.get('/bar/games/stake-limit',auth,(req,reply)=>{
    reply.header('Cache-Control','private, no-store');
    return stakeBalance(app.pg,req.user.id);
  });
  app.post('/bar/games/invites/:id/counter',auth,req=>{
    const b=z.object({cards:z.boolean(),stars:stakeSchema}).strict().parse(req.body);
    return counterOffer(app.pg,req.user.id,id.parse(req.params).id,b.cards,b.stars);
  });
  app.post('/bar/games/invites', auth, (req) => {
    const b = z.object({ userId: z.string().uuid(), kind,stars:stakeSchema.optional() }).strict().parse(req.body);
    return service.inviteGame(app.pg, req.user.id, b.userId, b.kind,b.stars);
  });
  app.post('/bar/games/invites/:id', auth, (req) => {
    const b=answerSchema.parse(req.body);
    return service.respondGame(app.pg,req.user.id,id.parse(req.params).id,b.action,b.stars);
  });
  const cardReactionParams=z.object({kind:z.enum(['online','maria','room']),id:z.string().uuid()});
  app.get('/bar/games/cards/:kind/:id/reactions',auth,req=>{
    const p=cardReactionParams.parse(req.params);return cardReactions(app.pg,req.user.id,p.kind,p.id);
  });
  app.post('/bar/games/cards/:kind/:id/reactions',auth,req=>{
    const p=cardReactionParams.parse(req.params);
    const input=z.object({requestId:z.string().uuid(),emoji:z.enum(POOL_REACTIONS)}).strict().parse(req.body);
    return cardReactions(app.pg,req.user.id,p.kind,p.id,input);
  });
  app.get('/bar/games/matches/:id', auth, (req) =>
    service.readGame(app.pg, req.user.id, id.parse(req.params).id,z.object({preview:z.literal('1').optional()}).parse(req.query).preview==='1'),
  );
  app.post('/bar/games/matches/:id/reactions', auth, (req) => {
    const body = z.object({requestId:z.string().uuid(),emoji:z.enum(POOL_REACTIONS)}).strict().parse(req.body);
    return service.sendPoolReaction(app.pg, req.user.id, id.parse(req.params).id, body.requestId, body.emoji);
  });
  app.post('/bar/games/matches/:id', auth, (req) =>
    service.actGame(
      app.pg,
      req.user.id,
      id.parse(req.params).id,
      z
        .object({
          requestId: z.string().uuid(),
          revision: z.number().int().nonnegative(),
          action: gameAction,
        })
        .strict()
        .parse(req.body),
    ),
  );
  app.post('/bar/games/local-cards', auth, (req) => {
    const b = z
      .object({ id: z.string().uuid(), leave: z.boolean().default(false), finish: z.boolean().default(false) })
      .parse(req.body);
    return service.localCards(app.pg, req.user.id, b.id, b.leave, b.finish);
  });
  if (options.backgroundTicksEnabled === false) return;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void service
      .tickGames(app.pg)
      .catch((error) => app.log.warn({ err: error }, 'bar game tick failed'))
      .finally(() => {
        running = false;
      });
  }, 1000);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));
};

import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { listCosmetics, purchaseCosmetic, selectCosmetic } from './service.js';
export const cosmeticRoutes: FastifyPluginAsync = async (app) => {
  const transaction = async <T>(fn: (client: PoolClient) => Promise<T>) => {
    const client = await app.pg.connect();
    try {
      await client.query('begin');
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  };
  app.get('/cosmetics', { preHandler: [app.authenticate] }, (req) =>
    listCosmetics(app.pg, req.user.id),
  );
  app.post('/cosmetics/purchase', { preHandler: [app.authenticate] }, async (req) => {
    const input = z
      .object({
        product_id: z.string().min(1).max(100),
        currency: z.enum(['coins', 'stars']),
        expected_price: z.number().int().min(0),
        request_key: z.string().uuid(),
      })
      .strict()
      .safeParse(req.body);
    if (!input.success) throw new AppError('bad_request', 'Некорректный запрос покупки.', 400);
    return transaction((client) => purchaseCosmetic(client, req.user.id, input.data));
  });
  app.patch('/cosmetics/selection', { preHandler: [app.authenticate] }, async (req) => {
    const input = z
      .object({
        kind: z.enum(['uniform', 'arena']),
        product_id: z.string().min(1).max(100).nullable(),
      })
      .strict()
      .safeParse(req.body);
    if (!input.success) throw new AppError('bad_request', 'Некорректный выбор товара.', 400);
    return transaction((client) => selectCosmetic(client, req.user.id, input.data));
  });
};

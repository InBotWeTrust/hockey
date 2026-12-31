import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { fetchAchievementCatalogueForUser } from './service.js';
import { TIERED_ACHIEVEMENT_IDS } from './stageCatalog.js';
import { claimCurrentAchievementStage, claimSingleAchievement } from './claimStage.js';

const paramsSchema = z.object({
  achievementId: z.string().min(1).max(120),
});

export const achievementRoutes: FastifyPluginAsync = async (app) => {
  app.get('/achievements/notifications', { preHandler: [app.authenticate] }, async (req) => {
    const catalogue = await fetchAchievementCatalogueForUser(app.pg, req.user.id);
    const allowed = catalogue.filter((a) => !a.accessRequirement).map((a) => a.id);
    const { rows } = await app.pg.query<{ id: string }>(
      `select n.id from achievement_notifications n join achievements a on a.id=n.achievement_id
       where n.user_id=$1 and n.shown_at is null and a.availability='active' and a.id=any($2::text[])
       order by n.created_at,n.id limit 200`,
      [req.user.id, allowed],
    );
    const hint = await app.pg.query<{ unseen: boolean }>(
      'select achievement_map_hint_shown_at is null as unseen from users where id=$1',
      [req.user.id],
    );
    return { notifications: rows, highlightTasks: hint.rows[0]?.unseen === true };
  });
  app.post('/achievements/notifications/seen', { preHandler: [app.authenticate] }, async (req) => {
    const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }).safeParse(req.body);
    if (!body.success) throw new AppError('bad_request', 'invalid notification ids', 400);
    await app.pg.query(
      `with marked as (
      update achievement_notifications set shown_at=now()
      where user_id=$1 and id=any($2::uuid[]) and shown_at is null returning id
    ) update users set achievement_map_hint_shown_at=coalesce(achievement_map_hint_shown_at,now())
      where id=$1 and exists(select 1 from marked)`,
      [req.user.id, body.data.ids],
    );
    return { ok: true };
  });

  app.get('/achievements', { preHandler: [app.authenticate] }, async (req) => {
    const achievements = await fetchAchievementCatalogueForUser(app.pg, req.user.id);
    return {
      achievements,
      unclaimedCount: achievements.filter(
        (achievement) => achievement.status === 'completed_unclaimed',
      ).length,
    };
  });

  app.post(
    '/achievements/:achievementId/claim',
    { preHandler: [app.authenticate] },
    async (req) => {
      const params = paramsSchema.safeParse(req.params);
      if (!params.success) throw new AppError('bad_request', 'invalid achievement id', 400);

      if (/^fans-\d+$/.test(params.data.achievementId))
        throw new AppError(
          'conflict',
          'Обновите приложение: награды за болельщиков теперь объединены в уровни.',
          409,
        );
      const client = await app.pg.connect();
      let result;
      try {
        await client.query('begin');
        const claim = TIERED_ACHIEVEMENT_IDS.has(params.data.achievementId)
          ? claimCurrentAchievementStage
          : claimSingleAchievement;
        result = await claim(client, req.user.id, params.data.achievementId, new Date());
        await client.query('commit');
      } catch (err) {
        await client.query('rollback').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
      const achievements = await fetchAchievementCatalogueForUser(app.pg, req.user.id);
      return {
        achievement: achievements.find((item) => item.id === params.data.achievementId),
        ...result,
        unclaimedCount: achievements.filter((item) => item.status === 'completed_unclaimed').length,
      };
    },
  );
};

import { assertAmateurAchievementAccess } from './amateurAccess.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { fetchAchievementCatalogueForUser, observeCareerExperience } from './service.js';
import { TIERED_ACHIEVEMENT_IDS } from './stageCatalog.js';
import { claimCurrentAchievementStage } from './claimStage.js';

const paramsSchema = z.object({
  achievementId: z.string().min(1).max(120),
});

interface ClaimableAchievementRow {
  achievement_id: string;
  title: string;
  claimed_at: Date | null;
  reward_currency: number | string;
  reward_stars: number | string;
  reward_experience: number | string;
  reward_tokens: number | string;
}

interface BalanceRow {
  currency_balance: number | string;
  star_balance: number | string;
  experience: number | string;
  token_balance: number | string;
}

export const achievementRoutes: FastifyPluginAsync = async (app) => {
  app.get('/achievements/notifications', { preHandler: [app.authenticate] }, async req => {
    const catalogue = await fetchAchievementCatalogueForUser(app.pg, req.user.id);
    const allowed = catalogue.filter(a => !a.accessRequirement).map(a => a.id);
    const { rows } = await app.pg.query<{ id: string }>(
      `select n.id from achievement_notifications n join achievements a on a.id=n.achievement_id
       where n.user_id=$1 and n.shown_at is null and a.availability='active' and a.id=any($2::text[])
       order by n.created_at,n.id limit 200`, [req.user.id,allowed]);
    const hint = await app.pg.query<{unseen:boolean}>('select achievement_map_hint_shown_at is null as unseen from users where id=$1', [req.user.id]);
    return { notifications: rows, highlightTasks: hint.rows[0]?.unseen === true };
  });
  app.post('/achievements/notifications/seen', { preHandler: [app.authenticate] }, async req => {
    const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }).safeParse(req.body);
    if (!body.success) throw new AppError('bad_request', 'invalid notification ids', 400);
    await app.pg.query(`with marked as (
      update achievement_notifications set shown_at=now()
      where user_id=$1 and id=any($2::uuid[]) and shown_at is null returning id
    ) update users set achievement_map_hint_shown_at=coalesce(achievement_map_hint_shown_at,now())
      where id=$1 and exists(select 1 from marked)`, [req.user.id,body.data.ids]);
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

      if (/^fans-\d+$/.test(params.data.achievementId)) throw new AppError('conflict', 'Обновите приложение: награды за болельщиков теперь объединены в уровни.', 409);
      const client = await app.pg.connect();
      try {
        await client.query('begin');
        if (TIERED_ACHIEVEMENT_IDS.has(params.data.achievementId)) {
          const result = await claimCurrentAchievementStage(
            client,
            req.user.id,
            params.data.achievementId,
            new Date(),
          );
          await client.query('commit');
          const achievements = await fetchAchievementCatalogueForUser(app.pg, req.user.id);
          return {
            achievement: achievements.find(
              (achievement) => achievement.id === params.data.achievementId,
            ),
            ...result,
            unclaimedCount: achievements.filter(
              (achievement) => achievement.status === 'completed_unclaimed',
            ).length,
          };
        }
        // Global economy lock order: users before user_currency_account.
        const lockedUser = await client.query('select id from users where id = $1 for update', [
          req.user.id,
        ]);
        if (lockedUser.rowCount === 0) throw new AppError('not_found', 'user not found', 404);
        if (
          params.data.achievementId === 'amateur-ticket' &&
          (await client.query('select 1 from amateur_career where user_id = $1', [req.user.id])).rowCount
        ) {
          throw new AppError('conflict', 'Комплекты выдаёт Арсенич при переходе в Любители.', 409);
        }
        await assertAmateurAchievementAccess(client,req.user.id,params.data.achievementId);
        const { rows } = await client.query<ClaimableAchievementRow>(
          `select ua.achievement_id, ua.claimed_at, a.title,
                a.reward_currency, a.reward_stars, a.reward_experience, a.reward_tokens
           from user_achievements ua
           join achievements a on a.id = ua.achievement_id
          where ua.user_id = $1 and ua.achievement_id = $2
          for update`,
          [req.user.id, params.data.achievementId],
        );
        const row = rows[0];
        if (!row) throw new AppError('not_found', 'achievement is not completed', 404);
        if (row.claimed_at !== null) {
          throw new AppError('conflict', 'achievement already claimed', 409);
        }

        const updatedUser = await client.query<{ experience: number }>(
          `update users
            set xp = xp + $2,
                experience = experience + $3
          where id = $1
          returning experience`,
          [req.user.id, row.reward_stars, row.reward_experience],
        );
        if (Number(row.reward_experience) > 0) {
          await observeCareerExperience(client, req.user.id, {
            eventKey: `achievement:${row.achievement_id}:reward`,
            occurredAt: new Date(),
            lifetimeTotal: Number(updatedUser.rows[0]!.experience),
          });
        }
        await client.query(
          `insert into user_currency_account (user_id) values ($1)
         on conflict do nothing`,
          [req.user.id],
        );
        const accountResult = await client.query<{
          balance: number | string;
          reserved_balance: number | string;
        }>(
          `update user_currency_account
            set balance = balance + $2, updated_at = now()
          where user_id = $1
          returning balance, reserved_balance`,
          [req.user.id, row.reward_currency],
        );
        const account = accountResult.rows[0];
        if (!account) throw new AppError('server_error', 'currency account missing', 500);
        await client.query(
          `insert into user_reward_token_account (user_id) values ($1)
           on conflict do nothing`,
          [req.user.id],
        );
        const tokenAccountResult = await client.query<{ balance: number | string }>(
          `update user_reward_token_account
              set balance = balance + $2, updated_at = now()
            where user_id = $1
            returning balance`,
          [req.user.id, row.reward_tokens],
        );
        const tokenAccount = tokenAccountResult.rows[0];
        if (!tokenAccount) throw new AppError('server_error', 'reward token account missing', 500);
        if (Number(row.reward_tokens) > 0) {
          await client.query(
            `insert into achievement_token_ledger
               (user_id, achievement_id, amount, balance_after)
             values ($1, $2, $3, $4)`,
            [req.user.id, row.achievement_id, row.reward_tokens, tokenAccount.balance],
          );
        }
        await client.query(
          `insert into currency_ledger
             (user_id, reason, available_delta, reserved_delta, balance_after, reserved_after, metadata)
           values ($1, 'achievement_reward', $2, 0, $3, $4, $5)`,
          [
            req.user.id,
            row.reward_currency,
            Number(account.balance),
            Number(account.reserved_balance),
            JSON.stringify({
              achievement_id: row.achievement_id,
              title: `Награда за достижение «${row.title}»`,
              stars: Number(row.reward_stars),
              experience: Number(row.reward_experience),
              tokens: Number(row.reward_tokens),
            }),
          ],
        );
        await client.query(
          `update user_achievements
            set claimed_at = now()
          where user_id = $1 and achievement_id = $2`,
          [req.user.id, params.data.achievementId],
        );
        await client.query('commit');

        const achievements = await fetchAchievementCatalogueForUser(app.pg, req.user.id);
        const claimed = achievements.find(
          (achievement) => achievement.id === params.data.achievementId,
        );
        const balances = await app.pg.query<BalanceRow>(
          `select coalesce(uca.balance, 0)::int as currency_balance,
                u.xp::int as star_balance,
                u.experience::int as experience,
                coalesce(urta.balance, 0)::int as token_balance
           from users u
           left join user_currency_account uca on uca.user_id = u.id
           left join user_reward_token_account urta on urta.user_id = u.id
          where u.id = $1`,
          [req.user.id],
        );
        const balance = balances.rows[0];

        return {
          achievement: claimed,
          rewards: {
            currency: Number(row.reward_currency),
            stars: Number(row.reward_stars),
            experience: Number(row.reward_experience),
            tokens: Number(row.reward_tokens),
          },
          balances: {
            currencyBalance: Number(balance?.currency_balance ?? 0),
            starBalance: Number(balance?.star_balance ?? 0),
            experienceBalance: Number(balance?.experience ?? 0),
            tokenBalance: Number(balance?.token_balance ?? 0),
          },
          unclaimedCount: achievements.filter(
            (achievement) => achievement.status === 'completed_unclaimed',
          ).length,
        };
      } catch (err) {
        await client.query('rollback').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
  );
};

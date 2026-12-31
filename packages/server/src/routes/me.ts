import { readShotStatistics } from '../profile/shotStatistics.js';
import { gymRoutes } from './gym.js';
import { readDiscipline } from '../progression/discipline.js';
import { gymInput } from '../progression/gym.js';
import { readCareer } from '../progression/career.js';
import type { FastifyPluginAsync } from 'fastify';
import { getFanSummary } from '../social/service.js';
import { z } from 'zod';
import { recomputeEffectiveProfile, type DisplaySource } from '../auth/profile.js';
import { canUseExperimentalTrainingCourt } from '../auth/featureAccess.js';
import { CAREER_UNLOCK_GOALS, getGameSettings, type GameSettings } from '../duel/gameSettings.js';
import { AppError } from '../plugins/errors.js';
import {
  buildProfileProgress,
  resolveCompetitionLevel,
  readPublicProfileProgress,
  fetchTrophyDetails,
  fetchTrophySummary,
} from '../profile/summary.js';
import { listPendingRegularSeasonPodiumCongratulations } from '../tournament/podiumCongratulations.js';
import { listExperienceRating } from '../profile/experienceRating.js';
import { listStatRating, statRatingMetricSchema } from '../profile/statRating.js';

interface MeRow {
  id: string;
  created_at: Date;
  registration_provider: 'telegram' | 'vk' | 'max' | null;
  registration_provider_id: string | null;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  role: 'player' | 'admin';
  grip: string;
  level: number;
  timezone: string;
  lifetime_shots_total: number;
  lifetime_goals_total: number;
  daily_goals_total: number;
  amateur_access_preserved: boolean;
  career?: boolean;
  display_source: DisplaySource;
  custom_display_name: string | null;
  custom_first_name: string | null;
  custom_last_name: string | null;
  custom_avatar_url: string | null;
  tg_id: string | null;
  tg_first_name: string | null;
  tg_last_name: string | null;
  tg_avatar_url: string | null;
  tg_username: string | null;
  vk_first_name: string | null;
  vk_last_name: string | null;
  vk_avatar_url: string | null;
  vk_username: string | null;
  linked_providers: string[] | null;
  currency_balance: number;
  star_balance: number;
  experience: number;
  beginner_onboarding_completed: boolean;
  amateur_onboarding_completed: boolean;
}

export function buildStoryProfileFields(
  row: Pick<MeRow, 'beginner_onboarding_completed' | 'amateur_onboarding_completed' | 'level' | 'daily_goals_total' | 'amateur_access_preserved'>,
  settings: Pick<GameSettings, 'amateur'>,
) {
  return {
    beginnerOnboardingCompleted: row.beginner_onboarding_completed,
    amateurOnboardingCompleted: row.amateur_onboarding_completed,
    amateurUnlockGoalsRequired: settings.amateur.unlockGoalsRequired,
    amateurQualifyingGoals: row.daily_goals_total,
    amateurTransitionStatus: resolveCompetitionLevel(
      row.level, row.daily_goals_total, settings.amateur.unlockGoalsRequired, row.amateur_access_preserved,
    ) === 'beginner'
      ? 'qualifying'
      : row.amateur_onboarding_completed ? 'complete' : 'onboarding_pending',
  };
}

async function getMe(app: Parameters<FastifyPluginAsync>[0], userId: string, options: {summary?: boolean; countersOnly?: boolean} = {}) {
  const { rows } = await app.pg.query<MeRow>(
    `select u.id, u.bio, u.created_at, u.display_name, u.avatar_url, u.role, u.grip, u.level, u.timezone,
            u.lifetime_shots_total, u.lifetime_goals_total, u.daily_goals_total, u.amateur_access_preserved, u.display_source,
            u.beginner_onboarding_completed, u.amateur_onboarding_completed,
            exists(select 1 from amateur_career where user_id=u.id) as career,
            u.custom_display_name, u.custom_first_name, u.custom_last_name, u.custom_avatar_url,
            tg.provider_uid as tg_id,
            u.tg_first_name, u.tg_last_name, u.tg_avatar_url, u.tg_username,
            u.vk_first_name, u.vk_last_name, u.vk_avatar_url, u.vk_username,
            u.xp::int as star_balance,
            u.experience::int as experience,
            coalesce(uca.balance, 0)::int as currency_balance,
            (select ap.provider
               from auth_providers ap
              where ap.user_id = u.id
              order by ap.created_at asc, ap.id asc
              limit 1) as registration_provider,
            (select ap.provider_uid
               from auth_providers ap
              where ap.user_id = u.id
              order by ap.created_at asc, ap.id asc
              limit 1) as registration_provider_id,
            coalesce(
              (select array_agg(ap.provider order by ap.provider)
                 from auth_providers ap
                where ap.user_id = u.id),
              array[]::text[]
            ) as linked_providers
       from users u
       left join user_currency_account uca on uca.user_id = u.id
       left join auth_providers tg
         on tg.user_id = u.id and tg.provider = 'telegram'
      where u.id = $1`,
    [userId],
  );
  if (rows.length === 0) {
    throw new AppError('not_found', 'user not found', 404);
  }
  const row = rows[0]!;
  const settings = await getGameSettings(app.pg);
  if (row.career) settings.amateur.unlockGoalsRequired = CAREER_UNLOCK_GOALS;
  const profileProgress = options.countersOnly
    ? await readPublicProfileProgress(app.pg, row, settings)
    : await buildProfileProgress(app.pg, row, { claimedOnly: false, settings });
  const [trophySummary, trophyDetails, referralAttention] = await Promise.all([
    fetchTrophySummary(app.pg, row.id),
    options.summary || options.countersOnly ? Promise.resolve(undefined) : fetchTrophyDetails(app.pg, row.id),
    app.pg.query<{ count: number }>(
      `select count(*)::int as count
         from referral_reward_unlock
        where inviter_user_id = $1 and claimed_at is null`,
      [row.id],
    ),
  ]);
  const experimentalTrainingCourt = await canUseExperimentalTrainingCourt(app.pg, {
    id: row.id,
    role: row.role,
  });

  return {
    id: row.id,
    registeredAt: row.created_at.toISOString(),
    social:await getFanSummary(app.pg,userId,userId),
    displayName: row.display_name,
    bio: row.bio,
    ...(row.avatar_url !== null ? { avatarUrl: row.avatar_url } : {}),
    role: row.role,
    experimentalTrainingCourt,
    grip: row.grip as 'right' | 'left',
    competitionLevel: profileProgress.competitionLevel,
    ...buildStoryProfileFields(row, settings),
    ...(row.career ? { amateurStarterSet: true } : {}),
    stats: profileProgress.stats,
    achievements: profileProgress.achievements,
    trophySummary,
    ...(trophyDetails === undefined ? {} : {trophyDetails}),
    ...(profileProgress.achievementSummary ? {achievementSummary:profileProgress.achievementSummary} : {}),
    unclaimedAchievementsCount: 'unclaimedAchievementsCount' in profileProgress ? profileProgress.unclaimedAchievementsCount : 0,
    unclaimedReferralRewardsCount: Number(referralAttention.rows[0]?.count ?? 0),
    currencyBalance: Number(row.currency_balance),
    starBalance: Number(row.star_balance),
    experienceBalance: Number(row.experience),
    registrationProvider:
      row.registration_provider ?? (row.display_source === 'vk' ? 'vk' : 'telegram'),
    registrationProviderId: row.registration_provider_id ?? row.id,
    displaySource: row.display_source,
    customDisplayName: row.custom_display_name,
    customFirstName: row.custom_first_name,
    customLastName: row.custom_last_name,
    customAvatarUrl: row.custom_avatar_url,
    linkedProviders: (row.linked_providers ?? []) as Array<'telegram' | 'vk' | 'max'>,
    ...(row.tg_id !== null ? { tgId: row.tg_id } : {}),
    ...(row.tg_username !== null ? { username: row.tg_username } : {}),
    tgFirstName: row.tg_first_name,
    tgLastName: row.tg_last_name,
    tgAvatarUrl: row.tg_avatar_url,
    tgUsername: row.tg_username,
    vkFirstName: row.vk_first_name,
    vkLastName: row.vk_last_name,
    vkAvatarUrl: row.vk_avatar_url,
    vkUsername: row.vk_username,
  };
}

export const meRoutes: FastifyPluginAsync = async (app) => {
  await app.register(gymRoutes);
  app.get('/profile/ratings/:metric', { preHandler: [app.authenticate] }, async (req) => {
    const params = z.object({ metric: statRatingMetricSchema }).safeParse(req.params);
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(50).default(30),
        cursor: z.string().min(1).optional(),
      })
      .safeParse(req.query);
    if (!params.success || !query.success)
      throw new AppError('bad_request', 'invalid rating request', 400);
    return listStatRating(app.pg, req.user.id, params.data.metric, {
      limit: query.data.limit,
      ...(query.data.cursor !== undefined ? { cursor: query.data.cursor } : {}),
    });
  });

  app.get('/profile/experience-rating', { preHandler: [app.authenticate] }, async (req) => {
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(50).default(30),
        cursor: z.string().min(1).optional(),
      })
      .safeParse(req.query);
    if (!query.success) throw new AppError('bad_request', 'invalid query', 400);
    return listExperienceRating(app.pg, req.user.id, {
      limit: query.data.limit,
      ...(query.data.cursor !== undefined ? { cursor: query.data.cursor } : {}),
    });
  });

  app.get('/me/tournament-congratulations', { preHandler: [app.authenticate] }, async (req) => ({
    pendingTournamentCongratulations: await listPendingRegularSeasonPodiumCongratulations(app.pg, req.user.id),
  }));

  app.get('/me/shot-statistics', { preHandler: [app.authenticate] }, async (req) => {
    z.object({}).strict().parse(req.query);
    return readShotStatistics(app.pg, req.user.id);
  });

  app.get('/me/career', { preHandler: [app.authenticate] }, async (req) => {
    z.object({}).strict().parse(req.query);
    const career = await readCareer(app.pg, req.user.id);
    if (!career) throw new AppError('not_found', 'Карьера недоступна', 404);
    return { ...career, gym: gymInput(career.player),
      discipline: career.goalie ? await readDiscipline(app.pg, req.user.id) : null };
  });

  app.get('/me', { preHandler: [app.authenticate] }, async (req) => {
    const query = z
      .object({ includeTournamentCongratulations: z.enum(['true', 'false']).optional(), summary:z.enum(['true','false']).optional(), countersOnly:z.enum(['true','false']).optional() })
      .safeParse(req.query);
    if (!query.success) {
      throw new AppError('bad_request', 'invalid query', 400);
    }
    const profile = await getMe(app, req.user.id, {summary:query.data.summary==='true', countersOnly:query.data.countersOnly==='true'});
    if (query.data.includeTournamentCongratulations !== 'true') return profile;
    return {
      ...profile,
      pendingTournamentCongratulations: await listPendingRegularSeasonPodiumCongratulations(
        app.pg,
        req.user.id,
      ),
    };
  });

  app.patch('/me', { preHandler: [app.authenticate] }, async (req) => {
    const body = z
      .object({
        bio: z.string().refine(value=>Array.from(value).length<=160).optional(),
        grip: z.enum(['right', 'left']).optional(),
        displaySource: z.enum(['telegram', 'vk', 'custom']).optional(),
        customFirstName: z.string().trim().min(1).max(60).optional(),
        customLastName: z.string().trim().min(1).max(60).optional(),
      })
      .refine(
        (value) =>
          value.bio !== undefined ||
          value.grip !== undefined ||
          value.displaySource !== undefined ||
          value.customFirstName !== undefined ||
          value.customLastName !== undefined,
      )
      .safeParse(req.body);
    if (!body.success) {
      throw new AppError('bad_request', 'invalid body', 400);
    }

    if ((body.data.customFirstName===undefined)!==(body.data.customLastName===undefined)) throw new AppError('bad_request','custom_profile_incomplete',400);
    if (body.data.bio !== undefined && body.data.customFirstName===undefined) await app.pg.query('update users set bio=$1 where id=$2',[body.data.bio.trim(),req.user.id]);

    if (body.data.grip !== undefined) {
      await app.pg.query('update users set grip = $1 where id = $2', [body.data.grip, req.user.id]);
    }

    if (body.data.customFirstName !== undefined || body.data.customLastName !== undefined) {
      if (body.data.customFirstName === undefined || body.data.customLastName === undefined) {
        throw new AppError('bad_request', 'custom_profile_incomplete', 400);
      }
      const customDisplayName = `${body.data.customFirstName} ${body.data.customLastName}`;
      await app.pg.query(
        `update users
            set display_source = 'custom',
                custom_first_name = $1,
                custom_last_name = $2,
                custom_display_name = $3,
                bio = coalesce($5,bio)
          where id = $4`,
        [body.data.customFirstName, body.data.customLastName, customDisplayName, req.user.id,body.data.bio?.trim()??null],
      );
      await recomputeEffectiveProfile(app.pg, req.user.id);
      return getMe(app, req.user.id);
    }

    if (body.data.displaySource !== undefined) {
      if (body.data.displaySource === 'custom') {
        await app.pg.query(
          `update users
              set display_source = 'custom',
                  custom_display_name = coalesce(custom_display_name, display_name)
            where id = $1`,
          [req.user.id],
        );
        await recomputeEffectiveProfile(app.pg, req.user.id);
        return getMe(app, req.user.id);
      }
      const provider = await app.pg.query(
        `select 1
           from auth_providers
          where user_id = $1 and provider = $2
          limit 1`,
        [req.user.id, body.data.displaySource],
      );
      if (provider.rowCount === 0) {
        throw new AppError('bad_request', 'display_source_unavailable', 400);
      }
      await app.pg.query('update users set display_source = $1 where id = $2', [
        body.data.displaySource,
        req.user.id,
      ]);
      await recomputeEffectiveProfile(app.pg, req.user.id);
    }

    return getMe(app, req.user.id);
  });
};

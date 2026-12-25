import { newYearRoutes } from './bonusGames/newYear.js';
import { cosmeticRoutes } from './cosmetics/routes.js';
import {caretakerRoutes} from './duel/daily/caretakerRoutes.js';
import {cityTourRoutes} from './analytics/cityTourRoutes.js';
import { noviceAnalyticsRoutes } from './analytics/noviceRoutes.js';
import { registerBarNoviceAccess } from './bar/noviceAccess.js';
import { performancePlugin } from './plugins/performance.js';
import { configureBarInviteChat } from './bar/inviteChat.js';
import { visitorRoutes } from './bar/visitorRoutes.js';
import {staffRoomRoutes} from './bar/staffRoomRoutes.js';
import Fastify from 'fastify';
import {cityWeatherRoutes} from './cityWeather/routes.js';
import { socialRoutes } from './social/routes.js';
import { healthRoutes } from './routes/health.js';
import { loadConfig, resolveBonusDailyAttemptLimit, type AppConfig } from './config.js';
import { dbPlugin } from './plugins/db.js';
import { redisPlugin } from './plugins/redis.js';
import { errorsPlugin } from './plugins/errors.js';
import { authPlugin } from './plugins/auth.js';
import { lastSeenPlugin } from './plugins/lastSeen.js';
import { realtimePlugin } from './plugins/realtime.js';
import { createTelegramTransport } from './auth/nativeTelegram.js';
import { authRoutes } from './routes/auth.js';
import { mobileAuthRoutes } from './routes/mobileAuth.js';
import { achievementRoutes } from './achievements/routes.js';
import { feedbackRoutes } from './routes/feedback.js';
import { inventoryRoutes } from './routes/inventory.js';
import { mediaRoutes } from './routes/media.js';
import { meRoutes } from './routes/me.js';
import { dailyRoutes } from './duel/daily/routes.js';
import { trainingRoutes } from './duel/training/routes.js';
import { initialTrainingCourseRoutes } from './duel/training/initialCourseRoutes.js';
import { advancedTrainingCourseRoutes } from './duel/training/advancedCourseRoutes.js';
import { advancedTrainingV2Routes } from './duel/training/advancedCourseV2Routes.js';
import { amateurDuelRoutes } from './duel/amateur/routes.js';
import { weeklyChallengeRoutes } from './weeklyChallenge/routes.js';
import { chatRoutes } from './chat/routes.js';
import { chatWs } from './chat/ws.js';
import { adminRoutes } from './admin/routes.js';
import { pushRoutes } from './push/routes.js';
import { pushSchedulerPlugin } from './plugins/pushScheduler.js';
import { tournamentLifecyclePlugin } from './plugins/tournamentLifecycle.js';
import { monthlyRatingLifecyclePlugin } from './plugins/monthlyRatingLifecycle.js';
import { createObjectStorageClient } from './storage/objectStorage.js';
import { arenaRoutes } from './arenas/routes.js';
import { bonusGameRoutes } from './bonusGames/routes.js';
import { onboardingRoutes } from './onboarding/routes.js';
import { onboardingAdminRoutes } from './onboarding/adminRoutes.js';
import { tournamentRoutes } from './tournament/routes.js';
import { barGameRoutes } from './bar/games/routes.js';
import { durakRoutes } from './bar/durakRoutes.js';
import { barLayoutRoutes } from './bar/layoutRoutes.js';
import { conversationRoutes } from './bar/conversationRoutes.js';
import { olegFightRoutes } from './bar/olegFightRoutes.js';
import { barRoutes } from './bar/routes.js';
import { tournamentWs } from './tournament/ws.js';
import { validateOfficialAccount } from './chat/officialAccount.js';
import { coinPackageRoutes } from './payments/routes.js';
import { createYooKassaClient, type YooKassaClient } from './payments/yookassaClient.js';
import { nativeCorsPlugin } from './plugins/nativeCors.js';
import { mobileReleaseRoutes } from './mobileRelease/routes.js';
import { referralRoutes } from './referrals/routes.js';
import { referralAdminRoutes } from './referrals/adminRoutes.js';
import { referralRiskCleanupPlugin } from './referrals/riskCleanup.js';
import { arsenichRoutes } from './arsenich/routes.js';
import { arsenichAdminRoutes } from './arsenich/adminRoutes.js';

export interface BuildAppOptions {
  duelFightWorkerEnabled?: boolean;
  duelFightRuntimeRecoveryEnabled?: boolean;
  config?: AppConfig;
  yookassaClient?: YooKassaClient;
  pushSchedulerEnabled?: boolean;
  pushWorkerEnabled?: boolean;
  tournamentLifecycleEnabled?: boolean;
  tournamentLifecycleIntervalMs?: number;
  monthlyRatingLifecycleEnabled?: boolean;
  monthlyRatingLifecycleIntervalMs?: number;
}

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const loggerOptions =
    config.NODE_ENV === 'development'
      ? {
          level: config.LOG_LEVEL,
          redact: { paths: ['req.body.token'], censor: '[REDACTED]' },
          transport: { target: 'pino-pretty', options: { colorize: true } },
        }
      : {
          level: config.LOG_LEVEL,
          redact: { paths: ['req.body.token'], censor: '[REDACTED]' },
        };

  const app = Fastify({ logger: loggerOptions });
  const pushVapidOptions = {
    ...(config.PUSH_VAPID_PUBLIC_KEY !== undefined
      ? { publicKey: config.PUSH_VAPID_PUBLIC_KEY }
      : {}),
    ...(config.PUSH_VAPID_PRIVATE_KEY !== undefined
      ? { privateKey: config.PUSH_VAPID_PRIVATE_KEY }
      : {}),
    ...(config.PUSH_VAPID_SUBJECT !== undefined ? { subject: config.PUSH_VAPID_SUBJECT } : {}),
  };
  const fcmOptions =
    config.FCM_PROJECT_ID !== undefined &&
    config.FCM_CLIENT_EMAIL !== undefined &&
    config.FCM_PRIVATE_KEY !== undefined
      ? {
          projectId: config.FCM_PROJECT_ID,
          clientEmail: config.FCM_CLIENT_EMAIL,
          privateKey: config.FCM_PRIVATE_KEY,
        }
      : undefined;
  const objectStorage =
    config.OBJECT_STORAGE_ENDPOINT !== undefined &&
    config.OBJECT_STORAGE_REGION !== undefined &&
    config.OBJECT_STORAGE_BUCKET !== undefined &&
    config.OBJECT_STORAGE_TENANT_ID !== undefined &&
    config.OBJECT_STORAGE_ACCESS_KEY_ID !== undefined &&
    config.OBJECT_STORAGE_SECRET_ACCESS_KEY !== undefined
      ? createObjectStorageClient({
          endpoint: config.OBJECT_STORAGE_ENDPOINT,
          region: config.OBJECT_STORAGE_REGION,
          bucket: config.OBJECT_STORAGE_BUCKET,
          tenantId: config.OBJECT_STORAGE_TENANT_ID,
          accessKeyId: config.OBJECT_STORAGE_ACCESS_KEY_ID,
          secretAccessKey: config.OBJECT_STORAGE_SECRET_ACCESS_KEY,
          ...(config.OBJECT_STORAGE_PUBLIC_BASE_URL !== undefined
            ? { publicBaseUrl: config.OBJECT_STORAGE_PUBLIC_BASE_URL }
            : {}),
          maxUploadBytes: config.OBJECT_STORAGE_MAX_UPLOAD_BYTES,
        })
      : undefined;

  await app.register(nativeCorsPlugin);
  await app.register(errorsPlugin);
  await app.register(dbPlugin, { connectionString: config.DATABASE_URL });
  if (config.SYSTEM_USER_ID !== undefined) {
    await validateOfficialAccount(app.pg, config.SYSTEM_USER_ID);
  }
  await app.register(redisPlugin, { url: config.REDIS_URL });
  await app.register(performancePlugin,{enabled:process.env.APP_PERFORMANCE_METRICS === '1'});
  await app.register(realtimePlugin);
  await app.register(monthlyRatingLifecyclePlugin, {
    enabled: options.monthlyRatingLifecycleEnabled ?? (config.NODE_ENV === 'test' ? false : true),
    ...(options.monthlyRatingLifecycleIntervalMs === undefined
      ? {}
      : { intervalMs: options.monthlyRatingLifecycleIntervalMs }),
  });
  await app.register(tournamentLifecyclePlugin, {
    enabled: options.tournamentLifecycleEnabled ?? (config.NODE_ENV === 'test' ? false : true),
    ...(options.tournamentLifecycleIntervalMs === undefined
      ? {}
      : { intervalMs: options.tournamentLifecycleIntervalMs }),
    classicSeedSecret: config.DAILY_SEED_SECRET,
    publisher: app.realtime,
    ...(config.SYSTEM_USER_ID === undefined ? {} : { systemUserId: config.SYSTEM_USER_ID }),
  });
  await app.register(authPlugin, { accessSecret: config.JWT_SECRET });
  await app.register(lastSeenPlugin);
  await app.register(healthRoutes);
  await app.register(caretakerRoutes);
  await app.register(mobileReleaseRoutes, {
    manifestPath:
      config.ANDROID_RELEASE_MANIFEST_PATH ?? '/var/lib/ultimate-hockey/android-release.json',
    publicKeys:
      config.ANDROID_MANIFEST_PUBLIC_KEYS_JSON === undefined
        ? {}
        : (JSON.parse(config.ANDROID_MANIFEST_PUBLIC_KEYS_JSON) as Record<string, string>),
  });
  const yookassaClient =
    options.yookassaClient ??
    (config.YOOKASSA_SHOP_ID !== undefined &&
    config.YOOKASSA_SECRET_KEY !== undefined &&
    config.YOOKASSA_RETURN_URL !== undefined
      ? createYooKassaClient({
          shopId: config.YOOKASSA_SHOP_ID,
          secretKey: config.YOOKASSA_SECRET_KEY,
          returnUrl: config.YOOKASSA_RETURN_URL,
        })
      : undefined);
  await app.register(coinPackageRoutes, yookassaClient ? { yookassaClient } : {});
  const telegramTransport = config.TELEGRAM_OAUTH_PROXY_URL
    ? createTelegramTransport(config.TELEGRAM_OAUTH_PROXY_URL)
    : undefined;
  if (telegramTransport) app.addHook('onClose', async () => telegramTransport.close());
  await app.register(authRoutes, {
    ...(telegramTransport ? { telegramTransport } : {}),
    telegramOidcEnabled: config.TELEGRAM_OIDC_ENABLED === true,
    ...(config.MAX_BOT_TOKEN && config.MAX_WEBHOOK_SECRET
      ? { max: { token: config.MAX_BOT_TOKEN, secret: config.MAX_WEBHOOK_SECRET } }
      : {}),
    telegramBotToken: config.TELEGRAM_BOT_TOKEN,
    ...(config.VK_APP_ID !== undefined ? { vkAppId: config.VK_APP_ID } : {}),
    ...(config.ACCOUNT_RECOVERY_TELEGRAM_PROVIDER_UIDS !== undefined
      ? {
          accountRecoveryTelegramProviderUids: config.ACCOUNT_RECOVERY_TELEGRAM_PROVIDER_UIDS.split(
            ',',
          )
            .map((uid) => uid.trim())
            .filter((uid) => uid.length > 0),
        }
      : {}),
    accessSecret: config.JWT_SECRET,
    refreshSecret: config.REFRESH_SECRET,
    ...(config.ACCESS_TOKEN_TTL_SEC === undefined ? {} : { accessTtlSec: config.ACCESS_TOKEN_TTL_SEC }),
    devLoginEnabled: config.NODE_ENV !== 'production',
    devAccessCodeLoginEnabled: config.DEV_ACCESS_CODE_LOGIN_ENABLED === true,
  });
  await app.register(mobileAuthRoutes, {
    ...(telegramTransport ? { telegramTransport } : {}),
    telegramOidcEnabled: config.TELEGRAM_OIDC_ENABLED === true,
    accessSecret: config.JWT_SECRET,
    refreshSecret: config.REFRESH_SECRET,
    ...(config.ACCESS_TOKEN_TTL_SEC === undefined ? {} : { accessTtlSec: config.ACCESS_TOKEN_TTL_SEC }),
    telegramBotToken: config.TELEGRAM_BOT_TOKEN,
    ...(config.VK_APP_ID === undefined ? {} : { vkAppId: config.VK_APP_ID }),
    ...(config.ACCOUNT_RECOVERY_TELEGRAM_PROVIDER_UIDS === undefined
      ? {}
      : {
          accountRecoveryTelegramProviderUids: config.ACCOUNT_RECOVERY_TELEGRAM_PROVIDER_UIDS.split(
            ',',
          )
            .map((uid) => uid.trim())
            .filter((uid) => uid.length > 0),
        }),
  });
  await app.register(onboardingRoutes, {
    tutorialSeedSecret: config.DAILY_SEED_SECRET,
    mediaAccessSecret: config.JWT_SECRET,
  });
  await app.register(arsenichRoutes);
  await app.register(arsenichAdminRoutes);
  await app.register(achievementRoutes);
  await app.register(socialRoutes);
  await app.register(feedbackRoutes, {
    ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
  });
  await app.register(meRoutes);
  await app.register(cityWeatherRoutes, {
    ...(config.WEATHERAPI_KEY?{apiKey:config.WEATHERAPI_KEY}:{}),
    ...(config.WEATHERAPI_PROXY_URL?{proxyUrl:config.WEATHERAPI_PROXY_URL}:{}),
  });
  await app.register(referralRoutes);
  await app.register(referralAdminRoutes);
  if (config.NODE_ENV !== 'test') await app.register(referralRiskCleanupPlugin);
  await app.register(arenaRoutes);
  await app.register(newYearRoutes, {
    limit: config.NEW_YEAR_DAILY_ATTEMPT_LIMIT ?? resolveBonusDailyAttemptLimit(config),
  });
  await app.register(bonusGameRoutes, {
    bonusSeedSecret: config.DAILY_SEED_SECRET,
    dailyAttemptLimit: resolveBonusDailyAttemptLimit(config),
    challengesEnabled: config.NODE_ENV !== 'production' || config.DEPLOYMENT_ENV === 'dev',
  });
  await app.register(inventoryRoutes);
  await app.register(cosmeticRoutes);
  await app.register(
    mediaRoutes,
    objectStorage !== undefined
      ? {
          objectStorage,
          mediaAccessSecret: config.JWT_SECRET,
          ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
        }
      : {
          mediaAccessSecret: config.JWT_SECRET,
          ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
        },
  );
  await app.register(dailyRoutes, { dailySeedSecret: config.DAILY_SEED_SECRET });
  await app.register(trainingRoutes, { trainingSeedSecret: config.DAILY_SEED_SECRET });
  await app.register(initialTrainingCourseRoutes, {
    trainingSeedSecret: config.DAILY_SEED_SECRET,
  });
  await app.register(advancedTrainingCourseRoutes, {
    trainingSeedSecret: config.DAILY_SEED_SECRET,
  });
  await app.register(advancedTrainingV2Routes, {
    trainingSeedSecret: config.DAILY_SEED_SECRET,
  });
  await app.register(chatWs, { accessSecret: config.JWT_SECRET });
  await app.register(amateurDuelRoutes, {
    accessSecret: config.JWT_SECRET,
    shotProgressWorkerEnabled: config.NODE_ENV !== 'test',
    fightWorkerEnabled: options.duelFightWorkerEnabled ?? config.NODE_ENV !== 'test',
    fightRuntimeRecoveryEnabled: options.duelFightRuntimeRecoveryEnabled ?? config.NODE_ENV !== 'test',
    duelSeedSecret: config.DAILY_SEED_SECRET,
    ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
  });
  await app.register(tournamentRoutes, {
    mediaAccessSecret: config.JWT_SECRET,
    tournamentGameSeedSecret: config.DAILY_SEED_SECRET,
    duelSeedSecret: config.DAILY_SEED_SECRET,
    ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
    ...(objectStorage !== undefined ? { objectStorage } : {}),
  });
  await app.register(weeklyChallengeRoutes);
  await app.register(chatRoutes, { ...pushVapidOptions, mediaAccessSecret: config.JWT_SECRET });
  await app.register(olegFightRoutes);
  registerBarNoviceAccess(app);
  await app.register(barLayoutRoutes);
  await app.register(visitorRoutes);
  await app.register(staffRoomRoutes);
  await app.register(conversationRoutes, {
    model: config.BAR_CONVERSATION_MODEL,
    ...(config.OPENAI_PROXY_URL?{openAIProxyUrl:config.OPENAI_PROXY_URL}:{}),
    closeRouterModel: config.BAR_CLOSEROUTER_MODEL,
    closeRouterProvider: config.BAR_CLOSEROUTER_PROVIDER,
    ...(config.CLOSEROUTER_API_KEY ? { closeRouterKey: config.CLOSEROUTER_API_KEY } : {}),
    ...(config.OPENAI_API_KEY ? { apiKey: config.OPENAI_API_KEY } : {}),
  });
  configureBarInviteChat(app.pg, app.realtime, app.redis);
  await app.register(durakRoutes, { backgroundTicksEnabled: config.NODE_ENV !== 'test' });
  await app.register(barGameRoutes, { backgroundTicksEnabled: config.NODE_ENV !== 'test' });
  await app.register(barRoutes, { accessSecret: config.JWT_SECRET });
  await app.register(tournamentWs, { accessSecret: config.JWT_SECRET });
  await app.register(pushRoutes, pushVapidOptions);
  await app.register(noviceAnalyticsRoutes);
  await app.register(cityTourRoutes);
  await app.register(
    adminRoutes,
    objectStorage !== undefined
      ? {
          objectStorage,
          mediaAccessSecret: config.JWT_SECRET,
          ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
        }
      : {
          mediaAccessSecret: config.JWT_SECRET,
          ...(config.SYSTEM_USER_ID !== undefined ? { systemUserId: config.SYSTEM_USER_ID } : {}),
        },
  );
  await app.register(
    onboardingAdminRoutes,
    objectStorage !== undefined
      ? {
          objectStorage,
          mediaAccessSecret: config.JWT_SECRET,
          tutorialSeedSecret: config.DAILY_SEED_SECRET,
        }
      : {
          mediaAccessSecret: config.JWT_SECRET,
          tutorialSeedSecret: config.DAILY_SEED_SECRET,
        },
  );
  await app.register(pushSchedulerPlugin, {
    ...pushVapidOptions,
    ...(fcmOptions === undefined ? {} : { fcm: fcmOptions }),
    scheduleEnabled:
      options.pushSchedulerEnabled ??
      config.PUSH_SCHEDULER_ENABLED ??
      config.NODE_ENV === 'production',
    workerEnabled:
      options.pushWorkerEnabled ?? config.PUSH_WORKER_ENABLED ?? config.NODE_ENV === 'production',
    workerConcurrency: config.PUSH_WORKER_CONCURRENCY,
    workerBatchSize: config.PUSH_WORKER_BATCH_SIZE,
    tournamentGameSeedSecret: config.DAILY_SEED_SECRET,
  });

  return app;
}

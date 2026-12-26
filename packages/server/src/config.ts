import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().min(1).optional(),
);

const optionalProxyUrl=z.preprocess(
 (value)=>value===''?undefined:value,
 z.string().url().refine(value=>{try{return ['http:','https:'].includes(new URL(value).protocol);}catch{return false;}},'Proxy must use HTTP or HTTPS').optional(),
);

const optionalBoolean = z.preprocess((value) => {
  if (value === '' || value === undefined) return undefined;
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return value;
}, z.boolean().optional());

const objectStorageKeys = [
  'OBJECT_STORAGE_ENDPOINT',
  'OBJECT_STORAGE_REGION',
  'OBJECT_STORAGE_BUCKET',
  'OBJECT_STORAGE_TENANT_ID',
  'OBJECT_STORAGE_ACCESS_KEY_ID',
  'OBJECT_STORAGE_SECRET_ACCESS_KEY',
] as const;

const yookassaKeys = ['YOOKASSA_SHOP_ID', 'YOOKASSA_SECRET_KEY', 'YOOKASSA_RETURN_URL'] as const;
const fcmKeys = ['FCM_PROJECT_ID', 'FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY'] as const;

const schema = z
  .object({
    DEPLOYMENT_ENV: z.enum(['dev', 'production']).default('production'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    OPENAI_API_KEY: optionalNonEmptyString,
    WEATHERAPI_KEY: optionalNonEmptyString,
    OPENAI_PROXY_URL: optionalProxyUrl,
    WEATHERAPI_PROXY_URL: optionalProxyUrl,
    TELEGRAM_AVATAR_PROXY_URL: optionalProxyUrl,
    CLOSEROUTER_API_KEY: optionalNonEmptyString,
    BAR_CLOSEROUTER_PROVIDER: z.string().regex(/^(auto|provider-\d+)$/).default('auto'),
    BAR_CLOSEROUTER_MODEL: z.string().min(1).default('openai/gpt-5.6-terra'),
    BAR_CONVERSATION_MODEL: z.string().min(1).default('gpt-5.6-terra'),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    JWT_SECRET: z.string().min(16),
    REFRESH_SECRET: z.string().min(16),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().min(60).max(30 * 24 * 60 * 60).optional(),
    NEW_YEAR_DAILY_ATTEMPT_LIMIT: z.coerce.number().int().min(1).max(3).optional(),
    BONUS_DAILY_ATTEMPT_LIMIT: z.coerce.number().int().min(1).max(100).optional(),
    TELEGRAM_OAUTH_PROXY_URL: optionalProxyUrl,
    TELEGRAM_OIDC_ENABLED: optionalBoolean,
    TELEGRAM_BOT_TOKEN: z.string().min(1),
    MAX_BOT_TOKEN: optionalNonEmptyString,
    MAX_WEBHOOK_SECRET: z.preprocess(
      value => value === '' ? undefined : value,
      z.string().regex(/^[A-Za-z0-9-]{32,256}$/).optional(),
    ),
    VK_APP_ID: optionalNonEmptyString,
    ACCOUNT_RECOVERY_TELEGRAM_PROVIDER_UIDS: optionalNonEmptyString,
    DEV_ACCESS_CODE_LOGIN_ENABLED: optionalBoolean,
    DAILY_SEED_SECRET: z.string().min(16),
    SYSTEM_USER_ID: z.string().uuid().optional(),
    PUSH_VAPID_PUBLIC_KEY: optionalNonEmptyString,
    PUSH_VAPID_PRIVATE_KEY: optionalNonEmptyString,
    PUSH_VAPID_SUBJECT: optionalNonEmptyString,
    FCM_PROJECT_ID: optionalNonEmptyString,
    FCM_CLIENT_EMAIL: optionalNonEmptyString,
    FCM_PRIVATE_KEY: z.preprocess(
      (value) =>
        value === '' || value === undefined
          ? undefined
          : typeof value === 'string'
            ? value.replace(/\\n/g, '\n')
            : value,
      z.string().min(1).optional(),
    ),
    ANDROID_RELEASE_MANIFEST_PATH: optionalNonEmptyString,
    ANDROID_MANIFEST_PUBLIC_KEYS_JSON: optionalNonEmptyString,
    PUSH_SCHEDULER_ENABLED: optionalBoolean,
    PUSH_WORKER_ENABLED: optionalBoolean,
    PUSH_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(25).default(5),
    PUSH_WORKER_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
    OBJECT_STORAGE_ENDPOINT: optionalNonEmptyString,
    OBJECT_STORAGE_REGION: optionalNonEmptyString,
    OBJECT_STORAGE_BUCKET: optionalNonEmptyString,
    OBJECT_STORAGE_TENANT_ID: optionalNonEmptyString,
    OBJECT_STORAGE_ACCESS_KEY_ID: optionalNonEmptyString,
    OBJECT_STORAGE_SECRET_ACCESS_KEY: optionalNonEmptyString,
    OBJECT_STORAGE_PUBLIC_BASE_URL: optionalNonEmptyString,
    OBJECT_STORAGE_MAX_UPLOAD_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .default(25 * 1024 * 1024),
    YOOKASSA_SHOP_ID: optionalNonEmptyString,
    YOOKASSA_SECRET_KEY: optionalNonEmptyString,
    YOOKASSA_RETURN_URL: optionalNonEmptyString,
  })
  .superRefine((value, ctx) => {
    const releaseValues = [
      value.ANDROID_RELEASE_MANIFEST_PATH,
      value.ANDROID_MANIFEST_PUBLIC_KEYS_JSON,
    ];
    if (
      releaseValues.some((item) => item !== undefined) &&
      releaseValues.some((item) => item === undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ANDROID_RELEASE_MANIFEST_PATH'],
        message: 'Android release config is incomplete',
      });
    }
    if (value.ANDROID_MANIFEST_PUBLIC_KEYS_JSON !== undefined) {
      try {
        const parsed = JSON.parse(value.ANDROID_MANIFEST_PUBLIC_KEYS_JSON) as unknown;
        if (
          parsed === null ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed) ||
          Object.values(parsed).some((item) => typeof item !== 'string' || item.length === 0)
        )
          throw new Error();
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ANDROID_MANIFEST_PUBLIC_KEYS_JSON'],
          message: 'invalid Android manifest public keys',
        });
      }
    }
    const configuredFcmKeys = fcmKeys.filter((key) => value[key] !== undefined);
    if (configuredFcmKeys.length > 0 && configuredFcmKeys.length < fcmKeys.length) {
      for (const key of fcmKeys) {
        if (value[key] !== undefined) continue;
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'FCM config is incomplete',
        });
      }
    }

    const configuredKeys = objectStorageKeys.filter((key) => value[key] !== undefined);
    if (configuredKeys.length > 0 && configuredKeys.length < objectStorageKeys.length) {
      for (const key of objectStorageKeys) {
        if (value[key] !== undefined) continue;
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'object storage config is incomplete',
        });
      }
    }

    const configuredYooKassaKeys = yookassaKeys.filter((key) => value[key] !== undefined);
    if (configuredYooKassaKeys.length > 0 && configuredYooKassaKeys.length < yookassaKeys.length) {
      for (const key of yookassaKeys) {
        if (value[key] !== undefined) continue;
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'YooKassa config is incomplete',
        });
      }
    }
  });

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return schema.parse(env);
}

export function resolveBonusDailyAttemptLimit(config: AppConfig): number {
  return config.BONUS_DAILY_ATTEMPT_LIMIT ?? (config.NODE_ENV === 'production' ? 2 : 100);
}

const migrationSchema = z.object({
  DATABASE_URL: z.string().url(),
});

export type MigrationConfig = z.infer<typeof migrationSchema>;

export function loadMigrationConfig(env: NodeJS.ProcessEnv = process.env): MigrationConfig {
  return migrationSchema.parse(env);
}

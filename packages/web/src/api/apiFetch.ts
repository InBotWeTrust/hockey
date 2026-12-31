import { refreshAchievementProgressAfterResponse } from '../achievements/refreshProgress.js';
import { useAuthStore } from '../auth/authStore.js';
import { getApiBaseUrl } from '../platform/runtime.js';

const GENERIC_SERVER_ERROR_MESSAGE = 'Не удалось выполнить запрос. Попробуйте ещё раз.';

const SERVER_ERROR_MESSAGES: Record<string, string> = {
  gym_unavailable: 'Спортзал доступен в новой карьере.',
  gym_changed: 'Попытка устарела. Начни заново.',
  gym_rest: 'Отдохни от упражнения до полуночи по Москве.',
  recovery_not_needed: 'Спортсмен уже отдохнул.',
  recovery_empty: 'Наборы закончились.',
  recovery_unavailable: 'Этот набор недоступен. Обнови запасы.',
  cosmetic_price_changed: 'Цена изменилась. Обновите магазин.',
  cosmetic_insufficient_coins: 'Недостаточно монет для покупки.',
  cosmetic_insufficient_stars: 'Недостаточно звёзд для покупки.',
  cosmetic_not_owned: 'Сначала купите этот товар.',
  city_required: 'Сначала пройдите этот город в бонусной игре.',
  bar_insufficient_funds: 'Не хватает монет или звёзд для покупки.',
  bar_price_changed: 'Условия покупки изменились. Обнови товары.',
  bar_game_limit: 'На сегодня закончились попытки на игры с персонажами.',
  conversation_limit: 'Сообщения закончились. Можно докупить запас у Игоря.',
  bar_settings_conflict: 'Настройки бара уже изменились. Обнови страницу.',
  bar_unavailable: 'Бар пока недоступен. Попробуй позже.',
  bar_star_capacity: 'Для такой ставки на балансе не хватит места под выигрыш. Укажи меньше.',
  bar_no_stars: 'Для игры нужна хотя бы одна звезда.',
  bar_invalid_stake: 'Укажи целое число звёзд.',
  bar_offer_expired: 'Предложение устарело. Попроси новую ставку.',
  bar_insufficient_stars: 'Не хватает звёзд. Измени ставку.',
  bar_input_rate: 'Слишком частые движения. Попробуй ещё раз.',
  bar_recipient_busy: 'Соперник уже играет или сидит за столом. Пригласи его позже.',
  bar_invite_incoming: 'Соперник уже пригласил тебя в эту игру. Ответь на приглашение в чате.',
  bar_invite_outgoing: 'Ты уже отправил приглашение с другой ставкой. Сначала отмени его в чате.',
  stake_changed: 'Условия изменились. Проверь актуальное приглашение в чате.',
  stake_limit: 'Лимит ставки превышен. Уменьши сумму.',
  card_busy: 'Сначала заверши партию или покинь карточный стол.',
  bar_game_busy: 'Сначала заверши текущую партию в баре.',
  bar_game_changed: 'Состояние партии изменилось. Обновляем поле.',
  bar_recipient_game_locked:
    'Приглашение не отправлено. Игра откроется сопернику, когда он получит статус «Любитель».',
  bar_game_unavailable: 'Эта игра доступна со статуса «Любитель».',
  bar_invite_expired: 'Приглашение уже недоступно.',
  payments_unavailable: 'Пополнение монет временно недоступно. Загляните позже.',
  coin_package_unavailable: 'Пакет больше недоступен. Обновите каталог и выберите другой.',
  payment_balance_capacity:
    'На балансе, включая зарезервированные монеты, недостаточно места для пополнения.',
  payment_attempt_conflict: 'Данные оплаты требуют проверки. Обратитесь в поддержку.',
  payment_provider_conflict: 'Данные оплаты требуют проверки. Обратитесь в поддержку.',
  payment_mismatch: 'Данные оплаты требуют проверки. Обратитесь в поддержку.',
  payment_attempt_expired:
    'Статус старой оплаты требует проверки. Не создавайте новую оплату; обратитесь в поддержку.',
  payment_provider_unavailable:
    'Не удалось получить ответ платёжного сервиса. Повторное нажатие продолжит проверку той же оплаты.',
  telegram_already_linked: 'Аккаунт уже занят',
  vk_already_linked: 'Аккаунт уже занят',
  unsupported_media_type: 'Это изображение не подходит. Выберите другое из галереи.',
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'Это изображение не подходит. Выберите другое из галереи.',
  'open duel already exists for this opponent': 'С этим игроком уже есть открытая дуэль.',
  bonus_level_locked: 'Бонус-игры доступны после открытия любительского уровня.',
  bonus_previous_game_required: 'Сначала завершите предыдущую бонус-игру.',
  bonus_purchase_required: 'Сначала откройте эту бонус-игру.',
  bonus_previous_level_required: 'Сначала пройдите предыдущий уровень.',
  bonus_level_not_supported: 'У этой игры пока нет уровней сложности.',
  bonus_invalid_level: 'Выберите уровень от 1 до 3.',
  bonus_daily_attempt_limit: 'Попытки на сегодня закончились. Новые будут доступны после полуночи.',
  bonus_insufficient_stars: 'Недостаточно звёзд для открытия бонус-игры.',
  bonus_price_changed: 'Цена игры изменилась. Проверьте каталог и подтвердите открытие снова.',
  bonus_game_inactive: 'Эта бонус-игра сейчас недоступна.',
  bonus_attempt_already_active: 'У вас уже есть незавершённая бонус-попытка.',
  bonus_attempt_not_active: 'Эта бонус-попытка больше не активна.',
  bonus_period_not_ready: 'Сейчас нельзя начать или продолжить этот период.',
  bonus_shot_index_mismatch: 'Бросок уже обработан. Обновляем состояние попытки.',
  bonus_shot_result_mismatch: 'Результат броска уточнён сервером.',
  bonus_game_core_version_mismatch: 'Версия игры изменилась. Обновите попытку.',
  bonus_shot_time_invalid: 'Время броска указано неверно.',
  bonus_shot_time_stale: 'Время броска устарело. Обновляем состояние попытки.',
  arena_not_owned: 'Эта домашняя площадка ещё не открыта.',
  arena_not_selectable: 'Эту домашнюю площадку сейчас нельзя выбрать.',
  arena_unavailable: 'Домашняя площадка временно недоступна.',
  onboarding_publish_invalid: 'Не удалось опубликовать: проверьте шаги и изображения.',
  onboarding_preview_unavailable: 'Предпросмотр недоступен: сначала добавьте шаги.',
  playoff_round_started: 'Раунд уже начался. Перенесите оставшиеся игры отдельно в календаре.',
  playoff_round_schedule_order:
    'Следующий раунд начинается раньше окончания предыдущего. Перенесите его даты вперёд.',
  tournament_schedule_date_not_future: 'Выберите будущую дату первого тура.',
  playoff_opponent_blocked:
    'Сегодня у вас игровой день серии плей-офф с этим соперником. Обычные дуэли между вами недоступны.',
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isAmateurLevelRequired(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === 'amateur_level_required';
}

function localizeServerError(message: string, code: string): string {
  return (
    SERVER_ERROR_MESSAGES[message] ?? SERVER_ERROR_MESSAGES[code] ?? GENERIC_SERVER_ERROR_MESSAGE
  );
}

const refreshInFlight = new Map<string, Promise<string | null>>();

export function __resetRefreshStateForTests(): void {
  refreshInFlight.clear();
}

async function parseError(res: Response): Promise<ApiError> {
  let code = 'http_error';
  let message = GENERIC_SERVER_ERROR_MESSAGE;
  let details: Record<string, unknown> | undefined;
  try {
    // Server (errorsPlugin) sends `{ error: { code, message } }`. Older
    // callers/tests may still send the flat `{ error, message }` shape, so
    // accept both.
    const body = (await res.json()) as {
      error?: string | { code?: string; message?: string; details?: unknown };
      message?: string;
    };
    if (typeof body.error === 'string') {
      code = body.error;
    } else if (body.error && typeof body.error === 'object') {
      if (body.error.code) code = body.error.code;
      if (body.error.message) message = body.error.message;
      if (
        body.error.details &&
        typeof body.error.details === 'object' &&
        !Array.isArray(body.error.details)
      ) {
        details = body.error.details as Record<string, unknown>;
      }
    }
    if (body.message) message = body.message;
  } catch {
    // ignore body parse failures
  }
  return new ApiError(res.status, code, localizeServerError(message, code), details);
}

async function runRefresh(): Promise<string | null> {
  const auth = useAuthStore.getState();
  const owner = auth.user?.id;
  const refreshToken = auth.refreshToken;
  if (!refreshToken) return null;

  const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { accessToken: string; refreshToken: string };
  const prev = useAuthStore.getState();
  if (!prev.user || prev.user.id !== owner || prev.refreshToken !== refreshToken) return null;
  useAuthStore.getState().setSession({
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    user: prev.user,
  });
  return body.accessToken;
}

async function refreshOnce(): Promise<string | null> {
  const { user, refreshToken } = useAuthStore.getState();
  const key = JSON.stringify([user?.id, refreshToken]);
  const existing = refreshInFlight.get(key);
  if (existing) return existing;
  const promise: Promise<string | null> = runRefresh().finally(() => {
    if (refreshInFlight.get(key) === promise) refreshInFlight.delete(key);
  });
  refreshInFlight.set(key, promise);
  return promise;
}

export async function refreshAccessToken(): Promise<string | null> {
  return refreshOnce();
}

function buildHeaders(init: RequestInit | undefined, token: string | null): Headers {
  const h = new Headers(init?.headers ?? {});
  if (!h.has('content-type') && init?.body && typeof init.body === 'string') {
    h.set('content-type', 'application/json');
  }
  if (token) h.set('Authorization', `Bearer ${token}`);
  return h;
}

async function rawRequest(
  path: string,
  init: RequestInit | undefined,
  token: string | null,
): Promise<Response> {
  return fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: buildHeaders(init, token),
  });
}

export async function apiFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const token = useAuthStore.getState().accessToken;
  const owner = useAuthStore.getState().user?.id;
  let res = await rawRequest(path, init, token);

  if (res.status === 401 && useAuthStore.getState().refreshToken) {
    const beforeRefresh = useAuthStore.getState();
    if (beforeRefresh.user?.id !== owner) throw await parseError(res);
    const newToken = await refreshOnce();
    const afterRefresh = useAuthStore.getState();
    if (afterRefresh.user?.id !== owner ||
        (!newToken && afterRefresh.refreshToken !== beforeRefresh.refreshToken)) {
      throw await parseError(res);
    }
    if (!newToken) {
      useAuthStore.getState().clearSession();
      throw await parseError(res);
    }
    res = await rawRequest(path, init, newToken);
  }

  if (!res.ok) throw await parseError(res);
  const body = res.status === 204 ? undefined : await res.json() as T;
  if (useAuthStore.getState().user?.id === owner) {
    refreshAchievementProgressAfterResponse(path, init?.method ?? 'GET', body, owner);
  }
  return body as T;
}

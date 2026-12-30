import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  apiFetch,
  ApiError,
  __resetRefreshStateForTests,
  isAmateurLevelRequired,
  refreshAccessToken,
} from './apiFetch.js';
import { useAuthStore } from '../auth/authStore.js';
import type { AuthUser } from '../auth/authStore.js';

function mockJson(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

describe('apiFetch', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.getState().clearSession();
    __resetRefreshStateForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, '__HOCKEY_NATIVE__', {
      configurable: true,
      value: undefined,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it.each([
    ['bar_insufficient_funds', 'Not enough coins or stars'],
    ['bar_price_changed', 'Purchase terms changed'],
    ['bar_game_limit', 'No character games left'],
    ['conversation_limit', 'No messages left'],
  ])(
    'localizes visitor refusal %s instead of exposing server details',
    async (code, _description) => {
      const messages: Record<string, string> = {
        bar_insufficient_funds: 'Не хватает монет или звёзд для покупки.',
        bar_price_changed: 'Условия покупки изменились. Обнови товары.',
        bar_game_limit: 'На сегодня закончились попытки на игры с персонажами.',
        conversation_limit: 'Сообщения закончились. Можно докупить запас у Игоря.',
      };
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        mockJson({ error: { code, message: 'private provider detail' } }, { status: 409 }),
      );
      await expect(apiFetch('/bar/visitor/purchases')).rejects.toMatchObject({
        code,
        message: messages[code!],
      });
    },
  );

  it.each([
    ['bar_recipient_busy', 'Соперник уже играет'],
    ['bar_invite_incoming', 'Соперник уже пригласил тебя'],
    ['bar_invite_outgoing', 'Ты уже отправил приглашение'],
    ['stake_changed', 'Условия изменились'],
    ['stake_limit', 'Лимит ставки'],
  ])('explains bar challenge conflict %s', async (code, reason) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson({ error: { code, message: 'internal detail' } }, { status: 409 }),
    );
    await expect(apiFetch('/bar/games/invites')).rejects.toMatchObject({
      code, message: expect.stringContaining(reason),
    });
  });

  it('explains why the opponent cannot receive a bar invitation', async () => {
    const code = 'bar_recipient_game_locked';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson({ error: { code, message: 'not localized' } }, { status: 403 }),
    );
    await expect(apiFetch('/bar/games/invites', { method: 'POST' })).rejects.toMatchObject({
      code,
      message: 'Приглашение не отправлено. Игра откроется сопернику, когда он получит статус «Любитель».',
    });
  });

  it('uses the canonical production API origin inside the Android shell', async () => {
    Object.defineProperty(globalThis, '__HOCKEY_NATIVE__', {
      configurable: true,
      value: { platform: 'android' },
      writable: true,
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockJson({ ok: 1 }));

    await apiFetch('/me');

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('https://ultimatehockey.ru/api/me');
  });

  it('sends Authorization header when token present', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'acc',
      refreshToken: 'ref',
      user: { id: 'u', displayName: 'A' },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockJson({ ok: 1 }));
    const data = await apiFetch<{ ok: number }>('/me');
    expect(data).toEqual({ ok: 1 });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('/api/me');
    const headers = new Headers(init!.headers);
    expect(headers.get('Authorization')).toBe('Bearer acc');
  });

  it('skips Authorization header when no token', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockJson({ ok: 1 }));
    await apiFetch('/anything');
    const [, init] = fetchSpy.mock.calls[0]!;
    const headers = new Headers(init!.headers);
    expect(headers.get('Authorization')).toBeNull();
  });

  it('throws ApiError on non-2xx without refresh', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson({ error: 'bad_request', message: 'nope' }, { status: 400 }),
    );
    await expect(apiFetch('/x')).rejects.toBeInstanceOf(ApiError);
  });

  it('explains a changed cosmetic price in the existing API error flow',async()=>{
    vi.spyOn(globalThis,'fetch').mockResolvedValue(mockJson({error:{code:'cosmetic_price_changed',message:'price changed'}},{status:409}));
    await expect(apiFetch('/cosmetics/purchase')).rejects.toMatchObject({code:'cosmetic_price_changed',message:'Цена изменилась. Обновите магазин.'});
  });

  it('localizes a blocked challenge against a playoff opponent', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson(
        {
          error: {
            code: 'playoff_opponent_blocked',
            message: 'playoff opponent is unavailable for ordinary duels',
          },
        },
        { status: 409 },
      ),
    );

    await expect(apiFetch('/duel/amateur/challenge')).rejects.toMatchObject({
      code: 'playoff_opponent_blocked',
      message:
        'Сегодня у вас игровой день серии плей-офф с этим соперником. Обычные дуэли между вами недоступны.',
    });
  });

  it('preserves public error details for client-side recovery copy', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson(
        {
          error: {
            code: 'capacity_reached',
            message: 'capacity reached',
            details: {
              approvedCount: 14,
              participantLimit: 16,
              availableSlots: 2,
              pendingCount: 3,
            },
          },
        },
        { status: 409 },
      ),
    );

    await expect(apiFetch('/x')).rejects.toMatchObject({
      code: 'capacity_reached',
      details: {
        approvedCount: 14,
        participantLimit: 16,
        availableSlots: 2,
        pendingCount: 3,
      },
    });
  });

  it.each([
    ['payments_unavailable', /Пополнение.*временно недоступно/],
    ['coin_package_unavailable', /Пакет.*недоступен/],
    ['payment_balance_capacity', /балансе.*недостаточно места/],
    ['payment_attempt_conflict', /проверки.*поддержку/],
    ['payment_provider_conflict', /проверки.*поддержку/],
    ['payment_mismatch', /проверки.*поддержку/],
    ['payment_attempt_expired', /проверки.*поддержку/],
    ['payment_provider_unavailable', /ответ.*платёжного сервиса.*той же оплаты/],
  ])('gives safe payment recovery guidance for %s', async (code, guidance) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson({ error: { code, message: 'internal payment diagnostics' } }, { status: 409 }),
    );
    let received: unknown;
    try {
      await apiFetch('/bank/payments');
    } catch (error) {
      received = error;
    }
    expect(received).toBeInstanceOf(ApiError);
    expect((received as ApiError).message).toMatch(guidance);
    if (code === 'payment_attempt_expired') {
      expect((received as ApiError).message).not.toMatch(/попробуйте|повторите|ещё раз/i);
    }
  });

  it('recognizes only the stable Amateur access ApiError code', () => {
    expect(
      isAmateurLevelRequired(
        new ApiError(403, 'amateur_level_required', 'internal copy', {
          goalsRemaining: 184,
          unlockGoalsRequired: 300,
        }),
      ),
    ).toBe(true);
    expect(isAmateurLevelRequired(new ApiError(403, 'forbidden', 'internal copy'))).toBe(false);
    expect(isAmateurLevelRequired({ code: 'amateur_level_required', message: 'lookalike' })).toBe(
      false,
    );
  });

  it('preserves Amateur restriction details but never exposes its raw server message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson(
        {
          error: {
            code: 'amateur_level_required',
            message: 'database policy denied',
            details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
          },
        },
        { status: 403 },
      ),
    );

    await expect(apiFetch('/duel/amateur/matches')).rejects.toMatchObject({
      code: 'amateur_level_required',
      message: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
      details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });
  });

  it.each(['bad_request', 'unexpected_internal_code'])(
    'keeps unknown server code %s but never exposes its internal message',
    async (code) => {
      // This catches using server-provided diagnostics as player-facing UI copy.
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        mockJson(
          { error: { code, message: 'constraint users_private_secret violated' } },
          { status: 400 },
        ),
      );

      await expect(apiFetch('/x')).rejects.toMatchObject({
        code,
        message: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
      });
    },
  );

  it.each(['telegram_already_linked', 'vk_already_linked'])(
    'localizes auth conflict message %s',
    async (serverMessage) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        mockJson({ error: { code: 'conflict', message: serverMessage } }, { status: 409 }),
      );

      await expect(apiFetch('/auth/telegram')).rejects.toMatchObject({
        status: 409,
        code: 'conflict',
        message: 'Аккаунт уже занят',
      });
    },
  );

  it('localizes unsupported media type errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson(
        { error: { code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE', message: 'Unsupported Media Type' } },
        { status: 415 },
      ),
    );

    await expect(apiFetch('/chat/c/uploads')).rejects.toMatchObject({
      status: 415,
      code: 'FST_ERR_CTP_INVALID_MEDIA_TYPE',
      message: 'Это изображение не подходит. Выберите другое из галереи.',
    });
  });

  it('does not expose a technical status when an error has no readable body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 503 }));

    await expect(apiFetch('/x')).rejects.toMatchObject({
      status: 503,
      message: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    });
  });

  it.each([
    ['bonus_level_locked', 'Бонус-игры доступны после открытия любительского уровня.'],
    ['bonus_previous_game_required', 'Сначала завершите предыдущую бонус-игру.'],
    ['bonus_purchase_required', 'Сначала откройте эту бонус-игру.'],
    ['bonus_insufficient_stars', 'Недостаточно звёзд для открытия бонус-игры.'],
    [
      'bonus_price_changed',
      'Цена игры изменилась. Проверьте каталог и подтвердите открытие снова.',
    ],
    ['bonus_game_inactive', 'Эта бонус-игра сейчас недоступна.'],
    ['bonus_attempt_already_active', 'У вас уже есть незавершённая бонус-попытка.'],
    ['bonus_attempt_not_active', 'Эта бонус-попытка больше не активна.'],
    ['bonus_period_not_ready', 'Сейчас нельзя начать или продолжить этот период.'],
    ['bonus_shot_index_mismatch', 'Бросок уже обработан. Обновляем состояние попытки.'],
    ['bonus_shot_result_mismatch', 'Результат броска уточнён сервером.'],
    ['bonus_game_core_version_mismatch', 'Версия игры изменилась. Обновите попытку.'],
    ['bonus_shot_time_invalid', 'Время броска указано неверно.'],
    ['bonus_shot_time_stale', 'Время броска устарело. Обновляем состояние попытки.'],
    ['arena_not_owned', 'Эта домашняя площадка ещё не открыта.'],
    ['arena_not_selectable', 'Эту домашнюю площадку сейчас нельзя выбрать.'],
    ['arena_unavailable', 'Домашняя площадка временно недоступна.'],
    [
      'playoff_round_started',
      'Раунд уже начался. Перенесите оставшиеся игры отдельно в календаре.',
    ],
    [
      'playoff_round_schedule_order',
      'Следующий раунд начинается раньше окончания предыдущего. Перенесите его даты вперёд.',
    ],
    ['tournament_schedule_date_not_future', 'Выберите будущую дату первого тура.'],
  ])('localizes the stable player error %s without replacing its code', async (code, message) => {
    // This catches leaking server copy into player UI while preserving a stable branchable code.
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJson({ error: { code, message: 'internal server copy' } }, { status: 409 }),
    );

    await expect(apiFetch('/bonus-games')).rejects.toMatchObject({ code, message });
  });

  it('retries original request once after successful refresh', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'stale',
      refreshToken: 'ref',
      user: { id: 'u', displayName: 'A' },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      const authHeader = new Headers(init?.headers ?? {}).get('Authorization');
      if (url.endsWith('/auth/refresh')) {
        return mockJson({ accessToken: 'fresh', refreshToken: 'ref2' });
      }
      if (authHeader === 'Bearer fresh') {
        return mockJson({ ok: true });
      }
      return mockJson({ error: 'unauthenticated' }, { status: 401 });
    });

    const data = await apiFetch<{ ok: boolean }>('/me');
    expect(data).toEqual({ ok: true });
    expect(useAuthStore.getState().accessToken).toBe('fresh');
    expect(useAuthStore.getState().refreshToken).toBe('ref2');
    const calls = fetchSpy.mock.calls.map((c) => c[0]);
    expect(calls).toEqual(['/api/me', '/api/auth/refresh', '/api/me']);
  });

  it('clears session and throws if refresh fails', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'stale',
      refreshToken: 'ref',
      user: { id: 'u', displayName: 'A' },
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.endsWith('/auth/refresh')) {
        return mockJson({ error: 'unauthenticated' }, { status: 401 });
      }
      return mockJson({ error: 'unauthenticated' }, { status: 401 });
    });

    await expect(apiFetch('/me')).rejects.toBeInstanceOf(ApiError);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('does not retry when refreshToken absent', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(mockJson({ error: 'unauthenticated' }, { status: 401 }));
    await expect(apiFetch('/me')).rejects.toBeInstanceOf(ApiError);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('refreshAccessToken reuses the in-flight refresh promise (no parallel /auth/refresh calls)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ accessToken: 'AT2', refreshToken: 'RT2' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const user: AuthUser = { id: 'u1', displayName: 'U' };
    useAuthStore.setState({ accessToken: 'AT1', refreshToken: 'RT1', user });

    const [a, b] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);
    expect(a).toBe('AT2');
    expect(b).toBe('AT2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().accessToken).toBe('AT2');
  });
  it('does not replay a late 401 from a previous player using the current player session', async () => {
    useAuthStore.setState({ user: { id: 'a', displayName: 'A' }, accessToken: 'AT1', refreshToken: 'RT1' });
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>(done => { resolve = done; });
    const send = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(pending)
      .mockResolvedValueOnce(mockJson({ accessToken: 'BT2', refreshToken: 'BR2' }))
      .mockResolvedValue(mockJson({}));
    const request = apiFetch('/duel/daily/shot', { method: 'POST', body: '{}' });
    useAuthStore.setState({ user: { id: 'b', displayName: 'B' }, accessToken: 'BT1', refreshToken: 'BR1' });
    resolve(mockJson({ error: { code: 'unauthorized' } }, { status: 401 }));
    await expect(request).rejects.toMatchObject({ status: 401 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState()).toMatchObject({ accessToken: 'BT1', refreshToken: 'BR1', user: { id: 'b' } });
  });
  it('does not overwrite a new player session when an old refresh finishes', async () => {
    useAuthStore.setState({ user: { id: 'a', displayName: 'A' }, accessToken: 'AT1', refreshToken: 'RT1' });
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>(done => { resolve = done; });
    const send = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJson({ error: { code: 'unauthorized' } }, { status: 401 }))
      .mockReturnValueOnce(pending).mockResolvedValue(mockJson({}));
    const request = apiFetch('/duel/daily/shot', { method: 'POST', body: '{}' });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    useAuthStore.setState({ user: { id: 'b', displayName: 'B' }, accessToken: 'BT1', refreshToken: 'BR1' });
    resolve(mockJson({ accessToken: 'AT2', refreshToken: 'RT2' }));
    await expect(request).rejects.toMatchObject({ status: 401 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState()).toMatchObject({ accessToken: 'BT1', refreshToken: 'BR1', user: { id: 'b' } });
  });
  it('does not share refresh promises across different player sessions', async () => {
    let resolveA!: (response: Response) => void, resolveB!: (response: Response) => void;
    const send = vi.spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(new Promise(done => { resolveA = done; }))
      .mockReturnValueOnce(new Promise(done => { resolveB = done; }));
    useAuthStore.setState({ user: { id: 'a', displayName: 'A' }, accessToken: 'AT1', refreshToken: 'RT1' });
    const a = refreshAccessToken();
    useAuthStore.setState({ user: { id: 'b', displayName: 'B' }, accessToken: 'BT1', refreshToken: 'BR1' });
    const b = refreshAccessToken();
    try {
      expect(send).toHaveBeenCalledTimes(2);
      resolveB(mockJson({ accessToken: 'BT2', refreshToken: 'BR2' }));
      expect(await b).toBe('BT2');
      resolveA(mockJson({ accessToken: 'AT2', refreshToken: 'RT2' }));
      expect(await a).toBeNull();
      expect(useAuthStore.getState()).toMatchObject({ accessToken: 'BT2', refreshToken: 'BR2', user: { id: 'b' } });
    } finally { resolveA(mockJson({ accessToken: 'AT2', refreshToken: 'RT2' })); resolveB?.(mockJson({ accessToken: 'BT2', refreshToken: 'BR2' })); }
  });

  it('returns no refreshed token for an empty session', async () => {
    await expect(refreshAccessToken()).resolves.toBeNull();
  });

  it('reuses the original refresh when switching A to B and back to A before it finishes', async () => {
    let resolveA!: (response: Response) => void, resolveB!: (response: Response) => void;
    const send = vi.spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(new Promise(done => { resolveA = done; }))
      .mockReturnValueOnce(new Promise(done => { resolveB = done; }))
      .mockResolvedValue(mockJson({ error: 'unauthorized' }, { status: 401 }));
    const userA = { id: 'a', displayName: 'A' }, userB = { id: 'b', displayName: 'B' };
    useAuthStore.setState({ user: userA, accessToken: 'AT1', refreshToken: 'RT1' });
    const first = refreshAccessToken();
    useAuthStore.setState({ user: userB, accessToken: 'BT1', refreshToken: 'BR1' });
    const other = refreshAccessToken();
    useAuthStore.setState({ user: userA, accessToken: 'AT1', refreshToken: 'RT1' });
    const resumed = refreshAccessToken();
    try {
      expect(send).toHaveBeenCalledTimes(2);
      resolveA(mockJson({ accessToken: 'AT2', refreshToken: 'RT2' }));
      expect(await first).toBe('AT2');
      expect(await resumed).toBe('AT2');
      resolveB(mockJson({ accessToken: 'BT2', refreshToken: 'BR2' }));
      expect(await other).toBeNull();
      expect(useAuthStore.getState()).toMatchObject({ accessToken: 'AT2', user: { id: 'a' } });
    } finally { resolveA(mockJson({ accessToken: 'AT2', refreshToken: 'RT2' })); resolveB(mockJson({ accessToken: 'BT2', refreshToken: 'BR2' })); }
  });

});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LoginScreen } from './LoginScreen.js';
import { useAuthStore } from '../auth/authStore.js';

const designSystemCss = readFileSync(resolve(process.cwd(), 'src/app/design-system.css'), 'utf8');

type AuthCallback = (payload: Record<string, unknown>) => void;
type WindowWithCallbacks = typeof window & Record<string, AuthCallback | undefined>;
type TelegramWebAppWindow = typeof window & {
  Telegram?: {
    WebApp?: {
      initData?: string;
      ready?: () => void;
      expand?: () => void;
    };
  };
};

function renderWith(): { client: QueryClient } {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/" element={<div>home</div>} />
          <Route path="/demo" element={<div>demo mode</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client };
}

describe('LoginScreen', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    useAuthStore.getState().clearSession();
    delete (window as TelegramWebAppWindow).Telegram;
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_TELEGRAM_BOT_USERNAME', 'test_bot');
    vi.restoreAllMocks();
  });

  it('keeps the winter illustration on login only, without retired arena artwork', () => {
    const lightCss = readFileSync(resolve(process.cwd(), 'src/app/classic-light-theme.css'), 'utf8');
    for (const css of [designSystemCss, lightCss]) {
      expect(css).not.toMatch(/app-arena-ice|arena-(beginner|amateur)-reference/);
      expect(css).toMatch(/\.app-shell--login::before\s*\{[^}]*login-rink-journey-v9\.webp/);
      expect(css.match(/login-rink-journey/g)).toHaveLength(1);
    }
    expect(designSystemCss).not.toMatch(/\.login-screen__spacer\s*\{[^}]*max-height/);
    expect(designSystemCss).toMatch(/\.login-screen__actions\s*\{[^}]*margin: 0 auto;/);
  });

  it('renders the Telegram button', async () => {
    vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({max:false,telegramId:'123'}));
    renderWith();
    const heading = screen.getByRole('heading', { name: 'Ультимейт Хоккей' });
    expect(heading).toHaveClass('login-screen__title');
    expect(screen.getByAltText('Ультимейт Хоккей')).toHaveClass('login-screen__logo');
    expect(heading.closest('main')).toHaveClass('login-screen');
    expect(screen.getByText(/Нажимая «Войти»/)).toHaveClass('login-screen__terms');
    expect(screen.getByText('Построй карьеру профессионального хоккеиста')).toHaveClass(
      'login-screen__tagline',
    );
    for (const benefit of ['тренировки', 'игры', 'соревнования', 'призы']) {
      expect(screen.getByText(benefit)).toHaveClass('login-screen__benefit');
    }
    expect(await screen.findByTestId('telegram-login-container')).toBeInTheDocument();
    const vkButton = screen.getByRole('button', { name: /войти через вконтакте/i });
    expect(vkButton).toBeInTheDocument();
    expect(vkButton).toHaveClass('icon-btn');
    expect(vkButton.compareDocumentPosition(screen.getByPlaceholderText('Введите код')))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(vkButton.parentElement).toHaveClass('login-providers');
    expect(vkButton.querySelector('img')).toHaveAttribute('src', '/icons/vk-community.png');
    expect(screen.getByRole('button', { name: /демо-режим/i })).toHaveClass(
      'login-screen__auth-button',
    );
    expect(screen.getByRole('button', { name: /войти как dev/i })).toHaveClass(
      'login-screen__auth-button',
    );
    expect(screen.getByRole('link', { name: 'Условиями использования' })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(screen.getByRole('link', { name: 'Политикой конфиденциальности' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(
      screen.getByRole('link', { name: /согласие на обработку персональных данных/i }),
    ).toHaveAttribute('href', '/personal-data-consent');

    expect(vkButton.closest('main')).toHaveStyle({
      height: 'var(--app-viewport-height, 100dvh)',
      overflowY: 'auto',
    });
  });

  it('keeps three provider icons together and resumes MAX after returning to the PWA', async () => {
    const fetch = vi.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(Response.json({max:true,telegramId:'123'}))
      .mockResolvedValueOnce(Response.json({id:'a'.repeat(32),proof:'b'.repeat(43)}))
      .mockResolvedValueOnce(Response.json({state:'authenticated',session:{accessToken:'max-token',refreshToken:'r',user:{id:'u',displayName:'Игрок'}}}));
    renderWith();
    const button = await screen.findByRole('button',{name:'Войти через MAX'});
    expect(button.parentElement?.querySelectorAll('button')).toHaveLength(3);
    fireEvent.click(button);
    expect(await screen.findByRole('link',{name:'Открыть MAX'})).toHaveAttribute('href','https://max.ru/id101602099457_2_bot?start=uh_'+'a'.repeat(32));
    fireEvent(document,new Event('visibilitychange'));
    fireEvent(document,new Event('visibilitychange'));
    await screen.findByText('home');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sessionStorage.getItem('hockey.max.login')).toBeNull();
  });

  it('uses the OIDC popup without mounting the legacy widget', async () => {
    const auth = vi.fn((_opts: unknown, cb: (response: unknown) => void) =>
      cb({ id_token: 'signed', user: { id: 12345 } }),
    );
    auth
      .mockImplementationOnce(() => {})
      .mockImplementationOnce((_, cb) => cb({ error: 'popup_closed' }));
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ max: true, telegramId: '123', telegramOidc: true }))
      .mockResolvedValueOnce(Response.json({ nonce: 'cancel', proof: 'a' }))
      .mockResolvedValueOnce(Response.json({ nonce: 'closed', proof: 'b' }))
      .mockResolvedValueOnce(Response.json({ nonce: 'expired', proof: 'c' }))
      .mockResolvedValueOnce(Response.json({ error: 'expired' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ nonce: 'nonce', proof: 'proof' }))
      .mockResolvedValueOnce(
        Response.json({
          accessToken: 'a',
          refreshToken: 'r',
          user: { id: 'u1', displayName: 'Test' },
        }),
      );
    renderWith();
    await screen.findByRole('button', { name: 'Войти через MAX' });
    expect(screen.queryByTestId('telegram-login-container')).toBeNull();
    const script = await waitFor(() => {
      const node = document.querySelector('script[src*="oauth.telegram.org/js/telegram-login.js"]');
      expect(node).not.toBeNull();
      return node!;
    });
    vi.stubGlobal('Telegram', { Login: { auth } });
    fireEvent.load(script);
    const button = screen.getByRole('button', { name: 'Войти через Telegram' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Отменить вход' }));
    for (const count of [3, 4, 6]) {
      await waitFor(() => expect(send).toHaveBeenCalledTimes(count));
      const retry = screen.getByRole('button', { name: 'Войти через Telegram' });
      await waitFor(() => expect(retry).toBeEnabled());
      fireEvent.click(retry);
    }
    await screen.findByText('home');
    expect(auth).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: 123, nonce: 'nonce', scope: ['profile', 'write'] }),
      expect.any(Function),
    );
    const payload = JSON.parse(String(send.mock.calls[6]![1]?.body));
    expect(payload).toMatchObject({ proof: 'proof', idToken: 'signed' });
    expect(payload.id).toBeUndefined();
  });

  it('uses the Telegram popup with the public bot ID and falls back to the widget', async () => {
    const auth = vi.fn((_options:unknown, callback:(result:false)=>void)=>callback(false));
    vi.stubGlobal('Telegram',{Login:{auth}});
    vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({max:true,telegramId:'123'}));
    renderWith();
    await screen.findByRole('button',{name:'Войти через MAX'});
    const widget=screen.getByTestId('telegram-login-container').closest('[hidden]')!;
    fireEvent.click(screen.getByRole('button',{name:'Войти через Telegram'}));
    expect(auth).toHaveBeenCalledWith({bot_id:'123',request_access:'write'},expect.any(Function));
    expect(widget).not.toHaveAttribute('hidden');
  });

  it('requires explicit registration, and discards cancelled MAX requests', async () => {
    const fetch = vi.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(Response.json({max:true,telegramId:null}))
      .mockResolvedValueOnce(Response.json({id:'a'.repeat(32),proof:'b'.repeat(43)}))
      .mockResolvedValueOnce(Response.json({state:'new'}));
    renderWith();
    fireEvent.click(await screen.findByRole('button',{name:'Войти через MAX'}));
    await screen.findByRole('link',{name:'Открыть MAX'});
    fireEvent(document,new Event('visibilitychange'));
    await screen.findByRole('button',{name:'Создать новую карьеру'});
    expect(screen.queryByText(/привяжите MAX/i)).not.toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Отмена'}));
    fireEvent(document,new Event('visibilitychange'));
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sessionStorage.getItem('hockey.max.login')).toBeNull();
  });

  it('allows a fresh attempt after an expired response', async () => {
    vi.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(Response.json({max:true,telegramId:null}))
      .mockResolvedValueOnce(Response.json({id:'a'.repeat(32),proof:'b'.repeat(43)}))
      .mockResolvedValueOnce(Response.json({error:{code:'expired'}},{status:410}));
    renderWith();
    fireEvent.click(await screen.findByRole('button',{name:'Войти через MAX'}));
    await screen.findByRole('link',{name:'Открыть MAX'});
    fireEvent(document,new Event('visibilitychange'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Запрос устарел');
    expect(sessionStorage.getItem('hockey.max.login')).toBeNull();
    expect(screen.getByRole('button',{name:'Войти через MAX'})).toBeEnabled();
  });

  it('prefills and edits the optional referral code', () => {
    sessionStorage.setItem('hockey.pendingReferral', 'TEAM25');
    renderWith();
    const input = screen.getByRole('textbox', { name: /код приглашения/i });
    expect(input).toHaveValue('TEAM25');
    fireEvent.change(input, { target: { value: ' new-77 ' } });
    expect(input).toHaveValue('NEW-77');
    expect(sessionStorage.getItem('hockey.pendingReferral')).toBe('NEW-77');
  });

  it('matches the native Telegram widget dimensions for every login action', () => {
    expect(designSystemCss).toMatch(
      /\.login-screen__auth-button\s*{[^}]*width:\s*242px;[^}]*height:\s*40px;[^}]*min-height:\s*40px;/s,
    );
    expect(designSystemCss).toMatch(
      /\.login-screen__actions > \.login-screen__auth-button,[\s\S]*?{[^}]*width:\s*242px;[^}]*align-self:\s*center;/,
    );
    expect(designSystemCss).toMatch(
      /\.login-screen__auth-button--vk\s*{[^}]*gap:\s*8px;[^}]*font-size:\s*14px;/s,
    );
    expect(designSystemCss).toMatch(
      /\.login-screen__auth-button--vk \.login-screen__auth-icon\s*{[^}]*transform:\s*translateX\(-4px\);/s,
    );
  });

  it('opens the MAX bot directly from the Android icon row and resumes only once', async () => {
    const openMax = vi.fn().mockResolvedValue(undefined);
    const open = vi.fn();
    const secure = { save: vi.fn(), clear: vi.fn(), load: vi.fn().mockResolvedValue({}) };
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    vi.stubGlobal('Capacitor', {
      Plugins: { SocialLogin: { openMax }, Browser: { open }, SecureSession: secure },
    });
    const id = 'a'.repeat(32);
    const proof = 'b'.repeat(43);
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ max: true, telegramId: '123' }))
      .mockResolvedValueOnce(Response.json({ id, proof }))
      .mockResolvedValueOnce(
        Response.json({
          state: 'authenticated',
          session: {
            accessToken: 'token',
            refreshToken: 'r',
            user: { id: 'u', displayName: 'Игрок' },
          },
        }),
      );
    renderWith();
    const max = await screen.findByRole('button', { name: 'Войти через MAX' });
    expect(
      Array.from(max.parentElement!.querySelectorAll('button'), (b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual(['Войти через Telegram', 'Войти через ВКонтакте', 'Войти через MAX']);
    await waitFor(() => expect(max).toBeEnabled());
    fireEvent.click(max);
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть MAX' }));
    expect(openMax).toHaveBeenCalledWith({ attemptId: id });
    expect(open).not.toHaveBeenCalled();
    expect(secure.save).toHaveBeenCalledWith({
      slot: 'pendingMax',
      value: expect.stringContaining(proof),
    });
    expect(sessionStorage.getItem('hockey.max.login')).toBeNull();
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('pageshow'));
    await screen.findByText('home');
    expect(send).toHaveBeenCalledTimes(3);
    expect(secure.clear).toHaveBeenCalledWith({ slot: 'pendingMax' });
  });

  it('restores a pending Android MAX login and offers a browser only on explicit request', async () => {
    const id = 'c'.repeat(32);
    const open = vi.fn();
    const secure = {
      clear: vi.fn(),
      load: vi
        .fn()
        .mockResolvedValue({
          value: JSON.stringify({ id, proof: 'd'.repeat(43), until: Date.now() + 60000 }),
        }),
    };
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    vi.stubGlobal('Capacitor', {
      Plugins: {
        SecureSession: secure,
        Browser: { open },
        SocialLogin: { openMax: vi.fn().mockRejectedValue(new Error('NOT_INSTALLED')) },
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ max: true, telegramId: null }),
    );
    renderWith();
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть MAX' }));
    const retry = await screen.findByRole('button', { name: 'Открыть MAX в браузере' });
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(retry);
    expect(open).toHaveBeenCalledWith({
      url: 'https://max.ru/id101602099457_2_bot?start=uh_' + id,
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Отмена' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(secure.clear).toHaveBeenCalledWith({ slot: 'pendingMax' });
  });

  it('offers a browser retry without opening it automatically on native SDK failure', async () => {
    const open = vi.fn();
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    vi.stubGlobal('Capacitor', {
      Plugins: {
        SecureSession: { save: vi.fn() },
        Browser: { open },
        SocialLogin: { availability: vi.fn().mockRejectedValue(new Error('NOT_CONFIGURED')) },
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({max:false})).mockResolvedValue(Response.json({ attemptId: 'retry' }));
    renderWith();
    fireEvent.click(screen.getByRole('button', { name: 'Войти через ВКонтакте' }));
    const retry = await screen.findByRole('button', { name: 'Войти через браузер' });
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(open).toHaveBeenCalledWith({
      url: 'https://ultimatehockey.ru/api/mobile/auth/vk/start?attempt=retry',
    }));
  });

  it('opens provider authentication outside the Android WebView', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    vi.stubGlobal('Capacitor', {
      getPlatform: () => 'android',
      Plugins: {
        SecureSession: { save: vi.fn().mockResolvedValue(undefined) },
        Browser: { open, close: vi.fn() },
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({max:false})).mockResolvedValue(
      new Response(JSON.stringify({ attemptId: 'native-attempt', expiresAt: 'soon' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderWith();
    expect(screen.getByRole('button', { name: 'Войти через ВКонтакте' })).toHaveClass('login-provider');
    expect(screen.getByRole('button', { name: /войти через telegram/i })).toHaveClass('login-provider');
    fireEvent.click(screen.getByRole('button', { name: /войти через telegram/i }));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith({
        url: 'https://ultimatehockey.ru/mobile-auth/telegram?attempt=native-attempt',
      }),
    );
    expect(screen.queryByTestId('telegram-login-container')).toBeNull();
  });

  it('keeps the brand compact above the provider buttons', () => {
    expect(designSystemCss).toMatch(
      /\.login-screen__logo\s*{[^}]*width:\s*clamp\(64px,\s*10dvh,\s*80px\);[^}]*height:\s*clamp\(64px,\s*10dvh,\s*80px\);/s,
    );
  });

  it('keeps the dev-code form inside the visual viewport when the soft keyboard opens', async () => {
    vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({max:false,telegramId:'123'}));
    vi.stubEnv('VITE_DEV_ACCESS_CODE_LOGIN_ENABLED', 'true');
    renderWith();

    expect(await screen.findByTestId('telegram-login-container')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /войти через вконтакте/i })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Код доступа' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Тестовый вход' }));

    expect(screen.getByRole('textbox', { name: 'Код доступа' }).closest('main')).toHaveStyle({
      height: 'var(--app-viewport-height, 100dvh)',
      overflowY: 'auto',
    });
  });

  it('hides secondary dev-code actions in a keyboard-sized visual viewport', () => {
    vi.stubGlobal('visualViewport', {
      height: 330,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubEnv('VITE_DEV_ACCESS_CODE_LOGIN_ENABLED', 'true');
    renderWith();
    fireEvent.click(screen.getByRole('button', { name: 'Тестовый вход' }));

    expect(screen.getByRole('textbox', { name: 'Код доступа' }).closest('main')).toHaveClass(
      'login-screen--compact-code',
    );
    expect(designSystemCss).toMatch(
      /\.login-screen--compact-code \.login-screen__actions > \.btn--ghost,[\s\S]*?\.login-screen--compact-code \.login-screen__terms\s*{[^}]*display:\s*none;/,
    );
  });

  it('opens demo mode without creating an auth session', () => {
    renderWith();
    fireEvent.click(screen.getByRole('button', { name: /демо-режим/i }));
    expect(screen.getByText('demo mode')).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('exchanges payload for session and navigates home', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({max:true,telegramId:'123'})).mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'a',
          refreshToken: 'r',
          user: { id: 'u1', displayName: 'Alice' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderWith();
    const script = (await screen.findByTestId('telegram-login-container')).querySelector('script')!;
    const cbName = script.getAttribute('data-onauth')!.replace('(user)', '');
    const cb = (window as WindowWithCallbacks)[cbName]!;
    cb({ id: 42, first_name: 'Alice', auth_date: 1, hash: 'x' });

    await waitFor(() => {
      expect(useAuthStore.getState().accessToken).toBe('a');
    });
    await waitFor(() => {
      expect(screen.getByText('home')).toBeInTheDocument();
    });
  });

  it('shows the legal clickwrap before logging in with Telegram Mini App initData', async () => {
    const ready = vi.fn();
    const expand = vi.fn();
    (window as TelegramWebAppWindow).Telegram = {
      WebApp: {
        initData: 'query_id=q&user=%7B%22id%22%3A42%7D&auth_date=1&hash=h',
        ready,
        expand,
      },
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'mini-access',
          refreshToken: 'mini-refresh',
          user: { id: 'u-mini', displayName: 'Mini Player', grip: 'right' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderWith();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Условия использования' })).toHaveAttribute(
      'href',
      '/terms',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Войти через Telegram' }));

    await waitFor(() => expect(useAuthStore.getState().accessToken).toBe('mini-access'));
    expect(useAuthStore.getState().user?.grip).toBe('right');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/telegram-mini-app',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('query_id=q'),
      }),
    );
    expect(ready).toHaveBeenCalled();
    expect(expand).toHaveBeenCalled();
    expect(screen.getByText('home')).toBeInTheDocument();
  });

  it('retries Telegram Mini App login after a temporary failure', async () => {
    (window as TelegramWebAppWindow).Telegram = {
      WebApp: {
        initData: 'query_id=q&user=%7B%22id%22%3A42%7D&auth_date=1&hash=h',
      },
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'temporary_failure' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: 'mini-access',
            refreshToken: 'mini-refresh',
            user: { id: 'u-mini', displayName: 'Mini Player', grip: 'right' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    renderWith();
    fireEvent.click(screen.getByRole('button', { name: 'Войти через Telegram' }));

    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Войти через Telegram' }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(useAuthStore.getState().accessToken).toBe('mini-access'));
    expect(screen.getByText('home')).toBeInTheDocument();
  });

  it('shows an error message on failed login', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({max:true,telegramId:'123'})).mockResolvedValue(
      new Response(JSON.stringify({ error: 'unauthenticated', message: 'bad hash' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderWith();
    const script = (await screen.findByTestId('telegram-login-container')).querySelector('script')!;
    const cbName = script.getAttribute('data-onauth')!.replace('(user)', '');
    const cb = (window as WindowWithCallbacks)[cbName]!;
    cb({ id: 42, first_name: 'Alice', auth_date: 1, hash: 'bad' });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Не удалось выполнить запрос. Попробуйте ещё раз.',
      );
    });
    expect(screen.queryByText(/bad hash|unauthenticated/i)).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('shows a Russian message when the account is already linked', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({max:true,telegramId:'123'})).mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: 'conflict', message: 'telegram_already_linked' } }),
        {
          status: 409,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    renderWith();
    const script = (await screen.findByTestId('telegram-login-container')).querySelector('script')!;
    const cbName = script.getAttribute('data-onauth')!.replace('(user)', '');
    const cb = (window as WindowWithCallbacks)[cbName]!;
    cb({ id: 42, first_name: 'Alice', auth_date: 1, hash: 'x' });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Аккаунт уже занят');
    });
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});

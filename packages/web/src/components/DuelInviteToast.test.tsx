import { classicTeam } from '@hockey/game-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DuelInviteToast } from './DuelInviteToast.js';
import { DUEL_INVITE_RECEIVED_EVENT } from '../chat/useChatSocket.js';
import type { ChatMessageDTO } from '../chat/api.js';
import * as amateurDuelApi from '../api/amateurDuel.js';
import type { DailyStateResponse } from '../api/duel.js';
import { useAmateurAccessToastStore } from '../amateur/amateurAccessStore.js';
import { useAuthStore } from '../auth/authStore.js';
import { useDailyStore } from '../stores/dailyStore.js';

function LocationProbe(): JSX.Element {
  const location = useLocation();
  return (
    <output aria-label="location">
      {location.pathname}
      {location.search}
    </output>
  );
}

function renderToast(
  suppressed = false,
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/chat/direct']}>
        <LocationProbe />
        <DuelInviteToast suppressed={suppressed} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function emitInvite(matchId = '11111111-1111-1111-1111-111111111111'): void {
  const message = {
    id: 'msg-1',
    chatId: 'chat-1',
    senderId: 'opponent-1',
    senderDisplayName: 'Дима',
    senderAvatarUrl: null,
    content: '',
    createdAt: '2026-05-29T10:00:00.000Z',
    isDeleted: false,
    replyToId: null,
    metadata: {
      type: 'amateur_duel_invite',
      matchId,
      challengerName: 'Дима',
      templateTitle: 'Экспресс',
      endsAt: new Date(Date.now() + 60_000).toISOString(),
    },
    reactions: [],
  } as ChatMessageDTO;

  act(() => {
    window.dispatchEvent(
      new CustomEvent(DUEL_INVITE_RECEIVED_EVENT, {
        detail: { chatId: 'chat-1', message },
      }),
    );
  });
}

describe('DuelInviteToast', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(amateurDuelApi, 'fetchAmateurMatch').mockResolvedValue({
      match: {
        status: 'invited',
        me: { state: 'invited' },
      } as amateurDuelApi.AmateurDuelMatchState,
    });
    useAuthStore.setState({
      accessToken: 'TOKEN',
      refreshToken: null,
      user: { id: 'me', displayName: 'Me', competitionLevel: 'amateur' },
    });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 300,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
  });

  it.each([
    ['Принять', 'acceptAmateurDuel'],
    ['Отклонить', 'declineAmateurDuel'],
  ] as const)('guards the global %s action locally for a known beginner', async (label, method) => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 116,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    const accept = vi.spyOn(amateurDuelApi, 'acceptAmateurDuel').mockResolvedValue({
      match: {} as Awaited<ReturnType<typeof amateurDuelApi.acceptAmateurDuel>>['match'],
    });
    const decline = vi.spyOn(amateurDuelApi, 'declineAmateurDuel').mockResolvedValue({
      match: {} as Awaited<ReturnType<typeof amateurDuelApi.declineAmateurDuel>>['match'],
    });

    renderToast();
    emitInvite();
    await waitFor(() => expect(screen.getByRole('button', { name: label })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: label }));

    expect(method === 'acceptAmateurDuel' ? accept : decline).not.toHaveBeenCalled();
    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
  });

  function mockComparison() {
    const athlete = { levels: [20, 40, 30], forms: [90, 90, 90], fatigue: 10 };
    const team = classicTeam(athlete, athlete, {});
    const stats = {
      played: 0,
      wins: 0,
      draws: 0,
      goals: 0,
      shots: 0,
      activeMs: 0,
      saves: 0,
      recent: [],
    };
    const id = '11111111-1111-1111-1111-111111111111';
    vi.mocked(amateurDuelApi.fetchAmateurMatch).mockResolvedValue({
      match: {
        id,
        status: 'invited',
        rules: { duelKind: 'express' },
        me: { state: 'invited', display_name: 'Я', classic: team },
        opponent: { user_id: 'opponent-1', display_name: 'Дима', classic: team },
        head_to_head: { me: stats, opponent: stats },
      } as unknown as amateurDuelApi.AmateurDuelMatchState,
    });
    return id;
  }

  it.each([
    ['Принять', 'acceptAmateurDuel'],
    ['Отклонить', 'declineAmateurDuel'],
  ] as const)('allows %s inside the comparison after the banner expires', async (label, method) => {
    const id = mockComparison();
    const reply = vi
      .spyOn(amateurDuelApi, method)
      .mockResolvedValue({ match: {} as amateurDuelApi.AmateurDuelMatchState });
    renderToast();
    emitInvite(id);
    fireEvent.click(await screen.findByRole('button', { name: 'Сравнить составы' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toContainElement(screen.getByText('Принять'));
    expect(dialog).toContainElement(screen.getByText('Отклонить'));
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 12_000);
    fireEvent.click(screen.getByRole('button', { name: 'Хоккеист · Я' }));
    expect(dialog).toContainElement(screen.getByText(label));
    fireEvent.click(screen.getByText(label));
    await waitFor(() => expect(reply).toHaveBeenCalledWith(id));
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it('compares both teams without accepting and closes a withdrawn comparison', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const accept = vi.spyOn(amateurDuelApi, 'acceptAmateurDuel');
    const decline = vi.spyOn(amateurDuelApi, 'declineAmateurDuel');
    const id = mockComparison();
    renderToast(false, client);
    emitInvite(id);
    expect(screen.queryByText('Сравнить составы')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Сравнить составы' }));
    expect(await screen.findByText('Первая встреча')).toBeInTheDocument();
    expect(screen.queryByText('На лёд')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(screen.getByText('Принять')).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Сравнить составы' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Вратарь · Дима' }));
    expect(screen.getByText('Без бонусов экипировки')).toBeInTheDocument();
    act(() =>
      client.setQueryData(['amateur-duel', 'invite-status', id], {
        match: { status: 'cancelled', me: { state: 'invited' } },
      }),
    );
    expect(await screen.findByText('Вызов отозван')).toBeInTheDocument();
    expect(screen.queryByText('Ширина защиты')).toBeNull();
    expect(accept).not.toHaveBeenCalled();
    expect(decline).not.toHaveBeenCalled();
  });

  it('inspects an invite without accepting and reports withdrawal while viewing', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const accept = vi.spyOn(amateurDuelApi, 'acceptAmateurDuel');
    renderToast(false, client);
    emitInvite();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Принять' })).toBeEnabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Профиль игрока Дима' }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(await screen.findByTestId('profile-sheet-backdrop')).toBeInTheDocument();
    act(() =>
      client.setQueryData(
        ['amateur-duel', 'invite-status', '11111111-1111-1111-1111-111111111111'],
        { match: { status: 'cancelled', me: { state: 'invited' } } },
      ),
    );
    expect(await screen.findByText('Вызов отозван')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Принять' })).toBeNull();
    expect(accept).not.toHaveBeenCalled();
  });

  it('accepts an incoming invite and opens the duel rink', async () => {
    const matchId = '22222222-2222-2222-2222-222222222222';
    const accept = vi.spyOn(amateurDuelApi, 'acceptAmateurDuel').mockResolvedValue({
      match: {} as Awaited<ReturnType<typeof amateurDuelApi.acceptAmateurDuel>>['match'],
    });
    vi.spyOn(amateurDuelApi, 'declineAmateurDuel').mockResolvedValue({
      match: {} as Awaited<ReturnType<typeof amateurDuelApi.declineAmateurDuel>>['match'],
    });

    renderToast();
    emitInvite(matchId);

    expect(screen.getByText('Дима вызывает на дуэль')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Принять' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Принять' }));

    await waitFor(() => expect(accept).toHaveBeenCalledWith(matchId));
    await waitFor(() =>
      expect(screen.getByLabelText('location')).toHaveTextContent(
        `/?view=amateur&match=${matchId}&play=1`,
      ),
    );
  });

  it('declines an incoming invite without navigation', async () => {
    vi.spyOn(amateurDuelApi, 'acceptAmateurDuel').mockResolvedValue({
      match: {} as Awaited<ReturnType<typeof amateurDuelApi.acceptAmateurDuel>>['match'],
    });
    const decline = vi.spyOn(amateurDuelApi, 'declineAmateurDuel').mockResolvedValue({
      match: {} as Awaited<ReturnType<typeof amateurDuelApi.declineAmateurDuel>>['match'],
    });

    renderToast();
    emitInvite();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Отклонить' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));

    await waitFor(() =>
      expect(decline).toHaveBeenCalledWith('11111111-1111-1111-1111-111111111111'),
    );
    expect(screen.getByLabelText('location')).toHaveTextContent('/chat/direct');
  });

  it('hides an invite toast after 5 seconds and highlights actions with red and green', () => {
    vi.useFakeTimers();
    renderToast();
    emitInvite();
    expect(screen.getByRole('button', { name: 'Отклонить' })).toHaveStyle({
      background: '#dc2626',
    });
    expect(screen.getByRole('button', { name: 'Принять' })).toHaveStyle({ background: '#16a34a' });
    act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByText('Дима вызывает на дуэль')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText('Дима вызывает на дуэль')).not.toBeInTheDocument();
  });
  it('does not show an already cancelled invitation even before its reply deadline', async () => {
    vi.mocked(amateurDuelApi.fetchAmateurMatch).mockResolvedValue({
      match: {
        status: 'cancelled',
        me: { state: 'invited' },
      } as amateurDuelApi.AmateurDuelMatchState,
    });
    renderToast();
    emitInvite();
    await waitFor(() => expect(amateurDuelApi.fetchAmateurMatch).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Принять' })).not.toBeInTheDocument(),
    );
  });
  it('does not restart the five-second lifetime when the same message is delivered again', () => {
    vi.useFakeTimers();
    renderToast();
    emitInvite();
    act(() => vi.advanceTimersByTime(4000));
    emitInvite();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText('Дима вызывает на дуэль')).not.toBeInTheDocument();
  });
  it('keeps the original deadline while gameplay suppresses a previously displayed toast', () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const view = renderToast(false, client);
    emitInvite();
    // Keep component identity and wrapper structure unchanged across the transition.
    const sameTree = (suppressed: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/chat/direct']}>
          <LocationProbe />
          <DuelInviteToast suppressed={suppressed} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    act(() => vi.advanceTimersByTime(6000));
    view.rerender(sameTree(true));
    act(() => vi.advanceTimersByTime(5000));
    view.rerender(sameTree(false));
    expect(screen.queryByText('Дима вызывает на дуэль')).not.toBeInTheDocument();
  });
  it('closes the visible toast when its status is refreshed after cancellation', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderToast(false, client);
    emitInvite();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Принять' })).toBeEnabled());
    vi.mocked(amateurDuelApi.fetchAmateurMatch).mockResolvedValue({
      match: {
        status: 'cancelled',
        me: { state: 'invited' },
      } as amateurDuelApi.AmateurDuelMatchState,
    });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['amateur-duel', 'invite-status'] });
    });
    await waitFor(() =>
      expect(screen.queryByText('Дима вызывает на дуэль')).not.toBeInTheDocument(),
    );
  });
  it('keeps an incoming invite hidden during gameplay and shows it after gameplay ends', () => {
    const view = renderToast(true);

    emitInvite();

    expect(screen.queryByText('Дима вызывает на дуэль')).toBeNull();
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/chat/direct']}>
          <LocationProbe />
          <DuelInviteToast suppressed={false} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Дима вызывает на дуэль')).toBeInTheDocument();
  });
});

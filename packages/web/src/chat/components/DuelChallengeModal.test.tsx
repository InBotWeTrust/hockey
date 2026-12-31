import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { useAmateurAccessToastStore } from '../../amateur/amateurAccessStore.js';
import { useAuthStore } from '../../auth/authStore.js';
import type { DailyStateResponse } from '../../api/duel.js';
import { useDailyStore } from '../../stores/dailyStore.js';
import { DuelChallengeModal } from './DuelChallengeModal.js';

const template = {
  id: 'template-express',
  title: 'Экспресс',
  description: '',
  difficulty: 'easy',
  duel_kind: 'express',
  duel_variant: 'time_attack',
  ranked_enabled: true,
  matchmaking_enabled: true,
  starts_at: '2026-01-01T00:00:00.000Z',
  ends_at: '2100-01-01T00:00:00.000Z',
  total_periods: 1,
  shots_per_period: 30,
  period_duration_ms: 180_000,
  break_duration_ms: 0,
  challenge_ttl_ms: 900_000,
  ready_duration_ms: 900_000,
  ready_no_show_cooldown_ms: 900_000,
  matchmaking_timeout_ms: 300_000,
  ranked_daily_limit: 20,
  ranked_same_opponent_limit: 5,
  power_cap: 100,
  goalie_id: 'rookie',
  period_speed_presets: [],
  period_rules: [{ periodNumber: 1, mode: 'time_attack', durationMs: 180_000, shotsLimit: null }],
  stake_amount: 0,
  entry_fee_amount: 0,
  required_inventory_item_id: null,
  inventory_charges_per_period: 0,
  win_points: 3,
  draw_points: 1,
  win_currency_reward: 0,
  draw_currency_reward: 0,
  win_star_reward: 0,
};

function renderModal(): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DuelChallengeModal
          opponentUserId="opponent-1"
          opponentName="Иван"
          onClose={() => undefined}
          onCreated={() => undefined}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DuelChallengeModal Amateur preview access', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: 'TOKEN',
      refreshToken: null,
      user: { id: 'me', displayName: 'Me', competitionLevel: 'beginner' },
    });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 116,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
  });

  it('retries comparison and keeps the selected format without sending the challenge', async () => {
    let calls = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = String(input);
      if (url.includes('/comparison?')) {
        expect(url).toContain('opponent_user_id=opponent-1');
        if (++calls === 1) return Response.json({}, { status: 503 });
        return Response.json({ comparison: null });
      }
      return Response.json(url.includes('/templates') ?
        { templates: [{ ...template, id: 'm', duel_kind: 'marathon' }] } : { available: true });
    });
    renderModal();
    const option = await screen.findByRole('button', { name: /Марафон · 4 сек/ });
    fireEvent.click(option);
    expect(calls).toBe(0);
    fireEvent.click(screen.getByText('Сравнить составы'));
    fireEvent.click(await screen.findByText('Повторить'));
    expect(await screen.findByText(/когда у обоих игроков/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Назад'));
    expect(option).toHaveAttribute('aria-pressed', 'true');
    expect(calls).toBe(2);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('keeps the challenge action reachable by scrolling within the viewport', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ templates: [] }), {
      headers: { 'content-type': 'application/json' },
    }));
    renderModal();
    const dialog = screen.getByRole('dialog', { name: 'Выбор типа дуэли' });
    expect(dialog.style.maxHeight).toBe('100%');
    expect(dialog.style.overflowY).toBe('auto');
    expect(dialog.style.boxSizing).toBe('border-box');
  });

  it.each([4000, 7000])('sends the selected %i-ms Marathon profile challenge', async (window) => {
    useAuthStore.getState().updateUser({ competitionLevel: 'amateur' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/templates') ? { templates: [{ ...template, id: 'marathon', duel_kind: 'marathon', title: 'Марафон', period_duration_ms: 240000 }] }
        : url.includes('/challenge-availability') ? { available: true } : { match: {} };
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderModal();
    const option = await screen.findByRole('button', { name: new RegExp(`Марафон · ${window / 1000} сек`) });
    fireEvent.click(option);
    expect(option).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('group', { name: 'Время на следующий гол' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Вызвать' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input, init]) => String(input).endsWith('/challenge') && init?.method === 'POST');
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ template_id: 'marathon', marathon_window_ms: window });
    });
  });


  it.each([null,'beginner','amateur'] as const)('sends a Rhythm profile challenge after qualification with session level %s', async (level) => {
    useAuthStore.setState({user:{id:'me',displayName:'Me',...(level?{competitionLevel:level}:{})}});
    useDailyStore.setState({data:{lifetime_total_goals:300,amateur_unlock_goals_required:300} as DailyStateResponse});
    const fetchMock=vi.spyOn(globalThis,'fetch').mockImplementation(async(input)=>{
      const data=String(input).includes('/templates')?{templates:[{...template,id:'rhythm',duel_kind:'rhythm',title:'Ритм',period_duration_ms:150000}]}:String(input).includes('/challenge-availability')?{available:true}:{match:{}};
      return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
    });
    renderModal();
    fireEvent.click(await screen.findByRole('button',{name:/Ритм/}));
    fireEvent.click(screen.getByRole('button',{name:'Вызвать'}));
    await waitFor(()=>{
      const call=fetchMock.mock.calls.find(([input,init])=>String(input).endsWith('/challenge')&&init?.method==='POST');
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({template_id:'rhythm',opponent_user_id:'opponent-1'});
    });
  });
  it('marks the selected duel type with a check indicator and pressed state', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'amateur' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ templates: [template] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderModal();

    const option = await screen.findByRole('button', { name: /Экспресс/ });
    await waitFor(() => expect(option).toHaveAttribute('aria-pressed', 'true'));
    expect(option.querySelector('.duel-equipment-option__check--selected svg')).toBeInTheDocument();
  });

  it('blocks a format when the opponent has reached its monthly limit', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'amateur' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const body = url.includes('/templates')
        ? { templates: [template, { ...template, id: 'template-classic', duel_kind: 'classic', title: 'Классика' }] }
        : { available: true, formats: {
          express: { available: false, reason: 'format', retryAt: '2026-10-01T00:00:00.000Z', player: 'opponent' },
          classic: { available: true, reason: null, retryAt: null, player: null },
        } };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderModal();
    const express = await screen.findByRole('button', { name: /Экспресс/ });
    await waitFor(() => expect(express).toBeDisabled());
    expect(express.querySelector('.duel-equipment-option__check')).toBeNull();
    const limitCopy = screen.getByText(/У соперника исчерпан месячный лимит этого формата/);
    const metaCopy = Array.from(express.querySelectorAll('span')).find(
      (node) => node.textContent === '3 мин',
    );
    expect(limitCopy).toBeInTheDocument();
    expect(metaCopy).toBeDefined();
    expect(metaCopy!.compareDocumentPosition(limitCopy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(limitCopy).toHaveStyle({ color: 'var(--muted)' });
    expect(screen.getByRole('button', { name: /Классика/ })).toBeEnabled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Классика/ })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('button', { name: /Классика/ }).querySelector('.duel-equipment-option__check--selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Вызвать' })).toBeEnabled();
  });

  it('guards profile challenge submission locally for a known beginner', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(
        JSON.stringify(url.includes('/templates') ? { templates: [template] } : { match: {} }),
        {
          status: init?.method === 'POST' ? 201 : 200,
          headers: { 'content-type': 'application/json' },
        },
      );
    });

    renderModal();
    const submit = await screen.findByRole('button', { name: 'Вызвать' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).endsWith('/duel/amateur/challenge') && init?.method === 'POST',
      ),
    ).toBe(false);
    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
  });

  it('uses the API fallback without a duplicate inline error for stale access', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'amateur' });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 300,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/templates')) {
        return new Response(JSON.stringify({ templates: [template] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      expect(init?.method).toBe('POST');
      return new Response(
        JSON.stringify({
          error: {
            code: 'amateur_level_required',
            message: 'internal policy',
            details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
          },
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      );
    });

    renderModal();
    const submit = await screen.findByRole('button', { name: 'Вызвать' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    await waitFor(() =>
      expect(useAmateurAccessToastStore.getState()).toMatchObject({
        sequence: 1,
        toast: { goalsRemaining: 184, unlockGoalsRequired: 300 },
      }),
    );
    expect(screen.queryByText('Не удалось выполнить запрос. Попробуйте ещё раз.')).toBeNull();
  });
});

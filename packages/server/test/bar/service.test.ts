import { describe, it, expect, vi } from 'vitest';
import type { Pool } from 'pg';
import { getBarBoard, getBarLive, isVisibleEntry, projectPlayer } from '../../src/bar/service.js';
const now = new Date('2026-10-07T12:00:00Z');
const row = {
  id: 'match',
  kind: 'duel' as const,
  title: null,
  match_id: 'match',
  home_user_id: 'a',
  away_user_id: 'b',
  status: 'invited',
  duel_status: 'invited',
  duel_kind: 'express' as const,
  starts_at: now,
  ends_at: new Date(now.getTime() + 60000),
  ready_expires_at: new Date(now.getTime() + 10000),
  match_group: 'upcoming' as const,
  home_score: 0,
  away_score: 0,
  rules_snapshot: {
    goalieId: 'rookie',
    periodDurationMs: 60000,
    breakDurationMs: 10000,
    totalPeriods: 3,
  },
  fight_paused_at: null,
};
const player = {
  user_id: 'a',
  match_id: 'match',
  display_name: 'Игрок',
  avatar_url: null,
  grip: 'left' as const,
  goals: 2,
  state: 'period_active',
  current_period: 1,
  period_started_at: now,
  break_started_at: null,
  period_paused_ms: 0,
  period_paused_at: null,
};
describe('public bar projections', () => {
  it('keeps cumulative shot count separate from the current period quota', () => {
    expect(projectPlayer({ ...player, current_shots: 2, shots_taken: 12 }, row, now)).toMatchObject(
      { shots: 2, shotsTaken: 12 },
    );
  });

  it('hides declined/expired invites including expiry exactly at the boundary', () => {
    expect(isVisibleEntry(row, now)).toBe(true);
    expect(isVisibleEntry({ ...row, status: 'cancelled' }, now)).toBe(false);
    expect(isVisibleEntry({ ...row, ready_expires_at: now }, now)).toBe(false);
    expect(isVisibleEntry({ ...row, ends_at: now }, now)).toBe(false);
  });
  it('projects period pauses and elapsed breaks without mutating gameplay', () => {
    expect(projectPlayer(player, row, now).state).toBe('period_active');
    expect(projectPlayer({ ...player, period_paused_at: now }, row, now).state).toBe('paused');
    expect(
      projectPlayer(
        { ...player, state: 'break_active', break_started_at: new Date(now.getTime() - 11000) },
        row,
        now,
      ).state,
    ).toBe('waiting');
  });
  it('keeps a scheduled fixture out of another match state and allowlists payloads', async () => {
    const fixture = {
      ...row,
      id: 'fixture',
      kind: 'tournament' as const,
      match_id: null,
      status: 'scheduled',
      duel_status: null,
      ready_expires_at: null,
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ ...fixture, online_total: 12, upcoming_total: 47 }] })
      .mockResolvedValueOnce({ rows: [player, { ...player, user_id: 'b' }] });
    const data = await getBarBoard({ query } as unknown as Pool, 0, now);
    expect(data.totals).toEqual({ online: 12, upcoming: 47 });
    expect(data.upcoming[0]?.players.map((p) => p.goals)).toEqual([0, 0]);
    expect(data.upcoming[0]?.players[0].state).toBe('waiting');
    expect(data.upcoming[0]?.format).toBe('express');
    expect(data.upcoming[0]?.totalPeriods).toBe(3);
    expect(JSON.stringify(data)).not.toMatch(/rules_snapshot|match_seed|period_started_at/);
    expect(query.mock.calls[0]?.[0]).toContain('t.visibility');
    expect(query.mock.calls[0]?.[0]).toContain('not exists');
  });
  it('returns totals even when the selected page has no matches', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: null, online_total: 12, upcoming_total: 47 }] });
    const data = await getBarBoard({ query } as unknown as Pool, 2, now);
    expect(data.totals).toEqual({ online: 12, upcoming: 47 });
    expect(data.online).toEqual([]);
    expect(data.upcoming).toEqual([]);
  });
  it('reads only delayed, bounded committed shots and never exposes seeds', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ ...row, status: 'active', duel_status: 'active', match_group: 'online' }],
      })
      .mockResolvedValueOnce({ rows: [player, { ...player, user_id: 'b' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'shot',
            user_id: 'a',
            period_number: 1,
            shot_index: 1,
            server_result: 'goal',
            created_at: new Date(now.getTime() - 4000),
            input_payload: { tapTime: 1000 },
            seed: 'shot-private',
            match_seed: 'match-private',
          },
        ],
      });
    const live = await getBarLive({ query } as unknown as Pool, 'duel', 'match', now);
    expect(live.shots[0]?.result).toBe('goal');
    expect(live.shots[0]?.shooterX).toBeGreaterThan(0);
    expect(JSON.stringify(live)).not.toContain('private');
    expect(query.mock.calls[2]?.[1][1]).toEqual(new Date(now.getTime() - 3000));
    expect(query.mock.calls[2]?.[0]).toContain('limit 40');
    expect(query.mock.calls[1]?.[1][2]).toEqual(new Date(now.getTime() - 3000));
    expect(query.mock.calls[1]?.[0]).toContain('recent.server_result');
    expect(query.mock.calls.every((c) => !String(c[0]).match(/\b(insert|update|delete)\b/i))).toBe(
      true,
    );
  });
  it('does not replay an old attempt when the fixture is scheduled for a new one', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            ...row,
            kind: 'tournament',
            status: 'scheduled',
            duel_status: 'settled',
            match_group: 'upcoming',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [player, { ...player, user_id: 'b' }] })
      .mockResolvedValueOnce({ rows: [] });
    const live = await getBarLive({ query } as unknown as Pool, 'tournament', 'match', now);
    expect(live.shots).toEqual([]);
    expect(live.playbackId).toBeNull();
    expect(live.match?.players.map((p) => p.goals)).toEqual([0, 0]);
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('keeps the final score when an active duel window ends before settlement runs', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            ...row,
            status: 'active',
            duel_status: 'active',
            ends_at: new Date(now.getTime() - 1000),
            match_group: 'upcoming',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [player, { ...player, user_id: 'b' }] })
      .mockResolvedValueOnce({ rows: [] });
    const live = await getBarLive({ query } as unknown as Pool, 'duel', 'match', now);
    expect(live.match?.group).toBe('finished');
    expect(live.match?.players.map((p) => p.goals)).toEqual([2, 2]);
    expect(live.complete).toBe(true);
  });
  it.each([[5999, 1], [6000, 0]] as const)('uses the personal Marathon pause on delayed screens at %i', async (elapsed, score) => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{
        ...row, duel_kind: 'marathon', status: 'active', duel_status: 'active', match_group: 'online',
        rules_snapshot: { ...row.rules_snapshot, totalPeriods: 1, marathonWindowMs: 4000,
          scoredClockVersion: 2, shotResultPauseMs: 1000 },
      }] })
      .mockResolvedValueOnce({ rows: [
        { ...player, period_started_at: new Date(now.getTime() - 3000 - elapsed) },
        { ...player, user_id: 'b' },
      ] })
      .mockResolvedValueOnce({ rows: ['goal', 'save'].map((server_result, i) => ({
        amateur_duel_match_id: 'match', user_id: 'a', server_result, awarded_points: 0,
        input_payload: { tapTime: i ? 4090 : 100, periodTapTime: i ? 4790 : 100,
          puckSpeedPerMs: 1, resultPauseMs: 700, marathonFlightMs: 500 },
      })) })
      .mockResolvedValueOnce({ rows: [] });
    const live = await getBarLive({ query } as unknown as Pool, 'duel', 'match', now);
    expect(live.match?.players[0]).toMatchObject({ goals: 1, shotsTaken: 2, score });
  });

  it.each(['sniper', 'marathon'] as const)(
    'keeps %s spectator score separate from raw goals and delayed',
    async (kind) => {
      const cutoff = new Date(now.getTime() - 3000);
      const query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              ...row,
              duel_kind: kind,
              status: 'active',
              duel_status: 'active',
              match_group: 'online',
              rules_snapshot: { ...row.rules_snapshot, totalPeriods: 1, marathonWindowMs: 4000 },
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            { ...player, period_started_at: new Date(now.getTime() - 10000) },
            { ...player, user_id: 'b' },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              amateur_duel_match_id: 'match',
              user_id: 'a',
              input_payload: { tapTime: 0, puckSpeedPerMs: 0.85 },
              server_result: 'goal',
              awarded_points: 40,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [] });
      const live = await getBarLive({ query } as unknown as Pool, 'duel', 'match', now);
      expect(live.match?.players[0]).toMatchObject({
        goals: 1,
        shotsTaken: 1,
        score: kind === 'sniper' ? 4 : 0,
      });
      expect(query.mock.calls[2]?.[1][1]).toEqual(cutoff);
      expect(query.mock.calls[2]?.[0]).toContain('created_at <= $2');
      if (kind === 'marathon') expect(live.match?.marathonWindowMs).toBe(4000);
      expect(JSON.stringify(live)).not.toMatch(/input_payload|rules_snapshot|match_seed/);
    },
  );
});

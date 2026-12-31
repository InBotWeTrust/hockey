import { fireEvent, render, screen } from '@testing-library/react';
import { classicTeam } from '@hockey/game-core';
import type { AmateurDuelMatchState } from '../../api/amateurDuel.js';
import { describe, it, expect } from 'vitest';
import { CareerComparison, CareerPassport } from './CareerComparison.js';

const athlete = { levels: [30, 40, 50], forms: [95, 81, 92], fatigue: 12 };
const classic = classicTeam(athlete, { ...athlete, fatigue: 21 }, {});
const me = {
  display_name: 'Иван',
  classic,
  uniform_sprites: { 'goalie-ready': '/kit.webp', 'goalie-save': '/save.webp' },
};
const opponent = {
  display_name: 'Антон',
  home_arena_artwork_url: '/bonus-games/world-tour/arenas/helsinki.webp',
  classic: classicTeam(athlete, {...athlete,style:{bias:1,pads:0}}, { stick: 3 }),
};
const stats = {
  played: 0,
  wins: 0,
  draws: 0,
  saves: 0,
  shots: 0,
  goals: 0,
  activeMs: 0,
  recent: [],
};
const match = {
  status: 'ready_check',
  rules: { duelKind: 'classic' },
  me,
  opponent,
  head_to_head: { me: stats, opponent: stats },
} as unknown as AmateurDuelMatchState;

describe('Career comparison', () => {
  it('labels the format without enabling classic physics', () => {
    const preview = {
      ...match,
      rules: { ...match.rules, duelKind: 'express_plus' },
      me: { display_name: me.display_name, team: me.classic },
      opponent: { display_name: opponent.display_name, team: opponent.classic },
    } as AmateurDuelMatchState;
    render(<CareerComparison match={preview} onClose={() => {}} />);
    expect(screen.getByText('Дуэль · Микс')).toBeTruthy();
    expect(screen.getByText('Первая встреча')).toBeTruthy();
  });

  it('switches athletes and shows the latest results in viewer order', () => {
    const view = render(<CareerComparison match={match} onClose={() => {}} />);
    expect(screen.getByText('Первая встреча')).toBeTruthy();

    expect(document.querySelector('img[src="/kit.webp"]')).toBeTruthy();
    expect(
      document.querySelector('img[src="/bonus-games/world-tour/goalkeepers/helsinki-ready.webp"]'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Вратарь · Антон' }));
    expect(screen.getByText('Без бонусов экипировки')).toBeTruthy();
    expect(screen.getByText('Защита')).toBeTruthy();
    expect(screen.getByText('21%')).toBeTruthy();
    expect(screen.queryByText('Слева')).toBeNull();
    expect(screen.queryByText('Справа')).toBeNull();
    expect(screen.getAllByRole('img',{name:/Ширина защиты .*максимальный просвет/})).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Хоккеист · Иван' }));
    expect(screen.getByText('Сила')).toBeTruthy();
    expect(screen.getAllByText('95%').length).toBe(2);
    view.rerender(
      <CareerComparison
        match={{
          ...match,
          status: 'active',
          head_to_head: {
            me: { ...stats, played: 12, recent: ['win', 'draw', 'loss'] },
            opponent: { ...stats, played: 12 },
          },
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('С учётом экипировки')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Личные встречи' }));
    expect(screen.getByText('Сейвы вратаря')).toBeTruthy();
    expect(screen.getByText('Скорострельность')).toBeTruthy();
    expect(
      [...document.querySelectorAll('.daily-calendar__duel-result')].map((e) =>
        e.getAttribute('aria-label'),
      ),
    ).toEqual(['Победа', 'Ничья', 'Поражение']);
    expect(document.body.textContent).not.toContain('NaN');
  });
  it('keeps global duel totals and rate in the profile', () => {
    render(
      <CareerPassport
        classic={classic}
        stats={{ ...stats, played: 15, wins: 6, draws: 3, goals: 23, activeMs: 120000 }}
      />,
    );
    expect(screen.getByText('11,5')).toBeTruthy();
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getByText('Защита')).toBeTruthy();
  });
});

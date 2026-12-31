import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildGameScoreboardModel, GameScoreboard, ScoreBoard } from './ScoreBoard.js';

const designSystemCss = readFileSync(resolve(process.cwd(), 'src/app/design-system.css'), 'utf8');

function expectTextOrder(text: string, parts: string[]): void {
  let lastIndex = -1;
  for (const part of parts) {
    const index = text.indexOf(part);
    expect(index).toBeGreaterThan(lastIndex);
    lastIndex = index;
  }
}

describe('ScoreBoard', () => {
  it('opens the comparison only on an explicit opponent tap', () => {
    let calls = 0;
    render(<ScoreBoard period={1} timer="01:00" goals={0} shots={0} opponent={{
      name:'Иван',avatarUrl:null,goals:0,shots:0,time:'Ждём',onCompare:()=>{calls++},
    }}/>);
    expect(calls).toBe(0);
    fireEvent.click(screen.getByRole('button',{name:'Сравнить с Иван'}));
    fireEvent.click(screen.getByText('И'));
    fireEvent.click(screen.getByText('Иван'));
    fireEvent.click(document.querySelector('.game-scoreboard__status-value')!);
    expect(calls).toBe(4);
  });
  it('keeps long feedback from widening the rink scoreboard stack', () => {
    const stackRule = designSystemCss.match(/\.game-scoreboard-stack \{(?<body>[\s\S]*?)\n\}/)?.groups?.body;
    expect(stackRule).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(stackRule).toContain('width: 100%;');
    expect(stackRule).toContain('min-width: 0;');
  });

  it('uses a translucent liquid-glass surface instead of an opaque fill', () => {
    const scoreboardRule = designSystemCss.match(/\.modal-card\.bar-conversation \{(?<body>[\s\S]*?)\n\}/)?.groups
      ?.body;

    expect(scoreboardRule).toContain('background: var(--liquid-chrome-bg)');
    expect(scoreboardRule).toContain('backdrop-filter: blur(18px) saturate(145%);');
    expect(scoreboardRule).not.toMatch(/rgba\([^)]*,\s*(?:0\.8[5-9]|0\.9\d?|1)\)/);
    expect(designSystemCss).toContain('@media (prefers-reduced-transparency: reduce)');
  });

  it('renders configurable rows with their own metric counts and a notice', () => {
    render(
      <GameScoreboard
        rows={[
          {
            id: 'summary',
            metrics: [
              { id: 'period', label: 'ПЕРИОД', value: '2/3', emphasis: 'small' },
              { id: 'timer', label: 'ПЕРЕРЫВ', value: '14:59', tone: 'timer' },
              { id: 'goals', label: 'ГОЛЫ', value: '18' },
            ],
          },
          {
            id: 'opponent',
            variant: 'secondary',
            metrics: [
              { id: 'opponent-shots', label: 'СОПЕРНИК', value: '19/30' },
              { id: 'opponent-status', label: 'СТАТУС', value: 'ИГРАЕТ 1/2' },
            ],
          },
        ]}
        statusLine={{
          id: 'opponent',
          label: 'Соперник',
          value: '19/30 · играет 1/2',
          avatarUrl: null,
          tone: 'active',
        }}
        notice="Нужно восстановиться"
      />,
    );

    expect(screen.getByLabelText('Игровое табло')).toHaveClass(
      'game-scoreboard',
      'game-scoreboard--stable-surface',
    );
    expect(screen.getByTestId('scoreboard-row-summary')).toHaveStyle({
      gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)',
    });
    expect(screen.getByTestId('scoreboard-row-opponent')).toHaveClass(
      'game-scoreboard__row--secondary',
    );
    expect(screen.getByText('14:59').closest('.game-scoreboard__metric')).toHaveClass(
      'game-scoreboard__metric--timer',
    );
    expect(screen.getByLabelText('Соперник: Соперник')).toHaveTextContent(
      'Соперник19/30 · играет 1/2',
    );
    expect(screen.getByText('Нужно восстановиться')).toHaveClass('game-scoreboard__notice');
  });

  it('puts all single-period metrics in one compact row with time last', () => {
    const model = buildGameScoreboardModel({
      period: 1,
      periodsTotal: 1,
      timer: '50',
      timerLabel: 'ЛИМИТ',
      goals: 7,
      shots: 18,
      shotsTotal: 50,
    });

    expect(model.rows).toEqual([
      {
        id: 'summary',
        metrics: [
          { id: 'period', label: 'ПЕРИОД', value: '1/1' },
          { id: 'goals', label: 'ГОЛЫ', value: '07' },
          { id: 'shots', label: 'БРОСКИ', value: '18/50' },
          { id: 'timer', label: 'ЛИМИТ', value: '50', tone: 'timer' },
        ],
      },
    ]);
    expect(model.notice).toBeUndefined();
  });

  it('uses compact typography for a custom exercise label', () => {
    const model = buildGameScoreboardModel({
      period: 1,
      periodsTotal: 5,
      periodLabel: 'УПРАЖНЕНИЕ',
      timer: '2/5',
      goals: 2,
      shots: 4,
    });

    expect(model.rows[0]?.metrics[0]).toMatchObject({
      label: 'УПРАЖНЕНИЕ',
      labelEmphasis: 'small',
    });
  });

  it('uses compact typography for a long countdown in every game mode', () => {
    render(
      <ScoreBoard
        period={3}
        timer="23:59:59"
        timerLabel="ДО ОБНОВЛЕНИЯ"
        goals={78}
        shots={90}
        shotsTotal={90}
      />,
    );

    expect(screen.getByText('23:59:59').closest('.game-scoreboard__metric')).toHaveClass(
      'game-scoreboard__metric--small',
    );
  });

  it('uses compact typography for a long timer label without wrapping it', () => {
    render(
      <ScoreBoard
        period={2}
        periodsTotal={3}
        timer="04:59"
        timerLabel="До технического поражения"
        goals={78}
        shots={90}
        shotsTotal={90}
      />,
    );

    const label = screen.getByText('До технического поражения');
    expect(label.closest('.game-scoreboard__metric')).toHaveClass(
      'game-scoreboard__metric--small',
    );
    expect(label).toHaveStyle({ whiteSpace: 'nowrap' });
  });

  it('uses compact typography for the duel readiness label', () => {
    render(
      <ScoreBoard
        period={1}
        periodsTotal={2}
        timer="14:45"
        timerLabel="Готовность"
        goals={0}
        shots={0}
        shotsTotal={30}
      />,
    );

    const label = screen.getByText('Готовность');
    expect(label.closest('.game-scoreboard__metric')).toHaveClass(
      'game-scoreboard__metric--small',
    );
    expect(label).toHaveStyle({ whiteSpace: 'nowrap' });
  });

  it('builds the existing duel order and opponent status notice', () => {
    const model = buildGameScoreboardModel({
      period: 1,
      periodsTotal: 2,
      timer: '02:10',
      timerLabel: 'ВРЕМЯ',
      goals: 12,
      shots: 17,
      shotsTotal: 30,
      opponent: {
        name: 'Соперник',
        avatarUrl: null,
        goals: 14,
        shots: 19,
        shotsLabel: '19/30',
        time: 'играет 1/2',
        timeTone: 'active',
      },
    });

    expect(model.rows[0]?.metrics.map(({ label, value }) => [label, value])).toEqual([
      ['ПЕРИОД', '1/2'],
      ['СЧЁТ', '12:14'],
      ['БРОСКИ', '17/30'],
      ['ВРЕМЯ', '02:10'],
    ]);
    expect(model.statusLine).toEqual({
      id: 'opponent',
      label: 'Соперник',
      value: '19/30 · ИГРАЕТ 1/2',
      avatarUrl: null,
      tone: 'active',
    });
    expect(model.notice).toBeUndefined();
  });

  it('keeps the regular game metric order without an opponent', () => {
    const { container } = render(<ScoreBoard period={1} timer="02:10" goals={12} shots={17} />);

    expectTextOrder(container.textContent ?? '', ['ПЕРИОД', 'ШАЙБЫ', 'БРОСКИ', 'ВРЕМЯ']);
  });

  it('puts duel time after score and shots when an opponent is present', () => {
    const { container } = render(
      <ScoreBoard
        period={1}
        periodsTotal={2}
        timer="02:10"
        goals={12}
        shots={17}
        shotsTotal={30}
        opponent={{
          name: 'Соперник',
          avatarUrl: null,
          goals: 14,
          shots: 19,
          shotsLabel: '19/30',
          time: 'играет 1/2',
          timeTone: 'active',
        }}
      />,
    );

    expectTextOrder(container.textContent ?? '', ['ПЕРИОД', 'СЧЁТ', 'БРОСКИ', 'ВРЕМЯ']);
  });
});

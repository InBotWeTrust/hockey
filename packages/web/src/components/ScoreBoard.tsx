import { AvatarImage } from './AvatarImage.js';
import {ChevronRight} from 'lucide-react';

export type GameScoreboardMetricTone = 'default' | 'timer' | 'muted' | 'warning' | 'danger';
export type GameScoreboardMetricEmphasis = 'default' | 'large' | 'small';

export interface GameScoreboardMetric {
  id: string;
  label: string;
  value: string;
  tone?: GameScoreboardMetricTone;
  emphasis?: GameScoreboardMetricEmphasis;
  columnWeight?: number;
  labelEmphasis?: 'default' | 'small';
}

export interface GameScoreboardRow {
  id: string;
  metrics: readonly GameScoreboardMetric[];
  variant?: 'primary' | 'secondary';
}

export interface GameScoreboardStatusLine {
  onCompare?: () => void;
  id: string;
  label: string;
  value: string;
  avatarUrl?: string | null;
  tone?: 'active' | 'muted' | 'danger';
}

export interface GameScoreboardModel {
  rows: readonly GameScoreboardRow[];
  statusLine?: GameScoreboardStatusLine;
  notice?: string;
}

export interface GameScoreboardProps extends GameScoreboardModel {
  ariaLabel?: string;
}

export interface ScoreBoardProps {
  period: number;
  periodsTotal?: number;
  periodLabel?: string | undefined;
  timer: string;
  timerLabel?: string | undefined;
  goals: number;
  scoreLabel?: string | undefined;
  shots: number;
  shotsTotal?: number | undefined;
  notice?: string | undefined;
  opponent?: ScoreBoardOpponent | undefined;
}

export interface ScoreBoardOpponent {
  onCompare?: () => void;
  scoreSeparator?: string;
  scoreColumnWeight?: number;
  name: string;
  avatarUrl: string | null;
  goals: number;
  shots: number;
  shotsLabel?: string | undefined;
  time: string;
  timeTone?: 'active' | 'muted' | 'danger';
}

interface BuildGameScoreboardModelArgs extends ScoreBoardProps {
  scoreLabel?: string;
}

function padded(value: number): string {
  return String(value).padStart(2, '0');
}

export function buildGameScoreboardModel({
  period,
  periodsTotal = 3,
  periodLabel = 'ПЕРИОД',
  timer,
  timerLabel = 'ВРЕМЯ',
  goals,
  shots,
  shotsTotal,
  notice,
  opponent,
  scoreLabel = 'ГОЛЫ',
}: BuildGameScoreboardModelArgs): GameScoreboardModel {
  const periodMetric: GameScoreboardMetric = {
    id: 'period',
    label: periodLabel,
    value: `${period}/${periodsTotal}`,
    ...(periodLabel.length >= 9 ? { labelEmphasis: 'small' as const } : {}),
  };
  const timerMetric: GameScoreboardMetric = {
    id: 'timer',
    label: timerLabel,
    value: timer,
    tone: 'timer',
    ...(timer.length >= 6 || timerLabel.length >= 18 || timerLabel === 'Готовность'
      ? { emphasis: 'small' as const }
      : {}),
  };
  const shotsMetric: GameScoreboardMetric = {
    id: 'shots',
    label: 'БРОСКИ',
    value:
      typeof shotsTotal === 'number' ? `${padded(shots)}/${padded(shotsTotal)}` : padded(shots),
  };
  const scoreMetric: GameScoreboardMetric = {
    id: opponent ? 'score' : 'goals',
    ...(opponent?.scoreColumnWeight === undefined ? {} : {columnWeight: opponent.scoreColumnWeight}),
    label: opponent ? 'СЧЁТ' : scoreLabel,
    value: opponent
      ? `${goals.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}${opponent.scoreSeparator ?? ':'}${opponent.goals.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}`
      : padded(goals),
  };
  const statusLine: GameScoreboardStatusLine | undefined = opponent
    ? {
        id: 'opponent',
        label: opponent.name,
        ...(opponent.onCompare ? {onCompare:opponent.onCompare} : {}),
        value: `${opponent.shotsLabel ?? String(opponent.shots)} · ${opponent.time.toUpperCase()}`,
        avatarUrl: opponent.avatarUrl,
        tone: opponent.timeTone ?? 'muted',
      }
    : undefined;

  const rows: GameScoreboardRow[] = [
    {
      id: 'summary',
      metrics: [periodMetric, scoreMetric, shotsMetric, timerMetric],
    },
  ];

  return {
    rows,
    ...(statusLine !== undefined ? { statusLine } : {}),
    ...(notice !== undefined ? { notice } : {}),
  };
}

export function GameScoreboard({
  rows,
  statusLine,
  notice,
  ariaLabel = 'Игровое табло',
}: GameScoreboardProps): JSX.Element {
  const StatusRow = statusLine?.onCompare ? 'button' : 'div';
  return (
    <section className="game-scoreboard game-scoreboard--stable-surface" aria-label={ariaLabel}>
      <div className="game-scoreboard__rows">
        {rows.map((row) => (
          <div
            key={row.id}
            className={`game-scoreboard__row${
              row.variant === 'secondary' ? ' game-scoreboard__row--secondary' : ''
            }${row.metrics.length >= 4 ? ' game-scoreboard__row--dense' : ''}`}
            data-testid={`scoreboard-row-${row.id}`}
            style={{ gridTemplateColumns: row.metrics.map((metric) =>
              `minmax(0, ${metric.columnWeight ?? (metric.id === 'score' && metric.value.length > 7 ? 2 : 1)}fr)`,
            ).join(' ') }}
          >
            {row.metrics.map((metric) => {
              const tone = metric.tone ?? 'default';
              const emphasis = metric.emphasis ?? 'default';
              return (
                <div
                  key={metric.id}
                  className={`game-scoreboard__metric game-scoreboard__metric--${tone} game-scoreboard__metric--${emphasis}`}
                >
                  <span
                    className={`game-scoreboard__label game-scoreboard__label--${metric.labelEmphasis ?? 'default'}`}
                    style={
                      tone === 'timer'
                        ? {
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                          }
                        : undefined
                    }
                  >
                    {metric.label}
                  </span>
                  <span
                    className="game-scoreboard__value"
                    style={{ containerType: 'inline-size', width: '100%' }}
                  >
                    <span style={{ fontSize: `min(1em, ${155 / Math.max(1, metric.value.length)}cqw)` }}>
                      {metric.id === 'score' && metric.value.includes('\u2009:\u2009') ? (
                        <>
                          {metric.value.split('\u2009:\u2009')[0]}
                          <span style={{ fontSize: '0.5em' }}>{'\u2009'}</span>
                          :
                          <span style={{ fontSize: '0.5em' }}>{'\u2009'}</span>
                          {metric.value.split('\u2009:\u2009')[1]}
                        </>
                      ) : metric.value}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {statusLine && (
        <StatusRow
          type={statusLine.onCompare ? 'button' : undefined}
          onClick={statusLine.onCompare}
          className={`game-scoreboard__status-line game-scoreboard__status-line--${statusLine.tone ?? 'muted'}`}
          aria-label={statusLine.onCompare ? `Сравнить с ${statusLine.label}` : `${statusLine.id === 'opponent' ? 'Соперник' : 'Статус'}: ${statusLine.label}`}
        >
          {statusLine.avatarUrl ? (
            <AvatarImage className="game-scoreboard__status-avatar" src={statusLine.avatarUrl} alt="" />
          ) : (
            <span className="game-scoreboard__status-avatar-fallback" aria-hidden="true">
              {statusLine.label.trim().charAt(0).toUpperCase() || '?'}
            </span>
          )}
          {statusLine.onCompare ? (
            <span className="game-scoreboard__compare">
              <span className="game-scoreboard__status-label">{statusLine.label}</span>
              <ChevronRight size={14} aria-hidden="true"/>
            </span>
          ) : <span className="game-scoreboard__status-label">{statusLine.label}</span>}
          <span className="game-scoreboard__status-value">{statusLine.value}</span>
        </StatusRow>
      )}
      {notice && <div className="game-scoreboard__notice">{notice}</div>}
    </section>
  );
}

/**
 * Compatibility adapter for the legacy direct rink. Shared PlayView uses the
 * same model builder and presentational component.
 */
export function ScoreBoard(props: ScoreBoardProps): JSX.Element {
  const model = buildGameScoreboardModel({
    ...props,
    scoreLabel: props.opponent ? 'СЧЁТ' : (props.scoreLabel ?? 'ШАЙБЫ'),
  });
  return <GameScoreboard {...model} />;
}

import { currencyStarColor } from '../../components/starText.js';
import {DuelOutcome,Rematch} from '../DuelActions.js';
import { VisitorGameGate } from '../VisitorGameGate.js';
import { NavalResult } from './NavalResult.js';
import { Star, X } from 'lucide-react';
import { ENGINE_VERSION, type BarGameId, type BarGameSnapshot } from '@hockey/game-core';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { gameArt, gameCopy, gameNames, characterNames, dartsDoubleOutRules, rules, timerRules } from './content.js';
export const gameClose = (close: () => void) => (
  <button className="icon-btn" aria-label="Закрыть" onClick={close}>
    <X size={18} />
  </button>
);
export function GameHelp({ kind, close, engineVersion = ENGINE_VERSION, notice, onRetry }: { kind: BarGameId; close: () => void; engineVersion?: number; notice?: string | null; onRetry?: (() => void) | undefined }) {
  const paragraphs = kind==='battleship' && engineVersion>=18
    ? rules.battleship.map(p=>p.startsWith('Неповреждённая подлодка')
      ? (engineVersion>=19 ? 'В начале манёвр недоступен. После попадания в подлодку и последующего промаха соперника манёвр открывается, пока жива уцелевшая часть. ' : '') + (engineVersion>=19 ? 'Подлодка не может занимать клетки с кораблями и точками. ' : 'Неповреждённая подлодка сдвигается на одну клетку без поворота, только на клетки без кораблей и точек. ') + 'Если подлодка подбита, уцелевшая часть может уйти в любую свободную клетку без точки. Между кораблями сохраняется пустая клетка. Перенос расходует обычный манёвр и передаёт ход. После спасения одноклеточная подлодка снова сдвигается только на одну клетку. Два манёвра за матч, три суммарно, если подлодка осталась последним кораблём. Оставленная часть горит слабее; повторный выстрел в неё не повреждает подлодку. Попадание в уцелевшую часть топит её. Вокруг потопленных кораблей автоматически появляются сплошные точки: подлодка не может занимать эти клетки.'
      : p).map(p=>engineVersion>=19 ? p.replace('манёвр открывается, пока жива уцелевшая часть.', 'можно один раз спасти уцелевшую часть.').replace('После спасения одноклеточная подлодка снова сдвигается только на одну клетку. Два манёвра за матч, три суммарно, если подлодка осталась последним кораблём.', 'Всего один манёвр за матч, даже если подлодка осталась последним кораблём. После спасения она больше не перемещается.') : p)
    : kind==='ochko'&&engineVersion>=12 ? [
    'Матч состоит из четырёх раздач одной колодой на 36 карт. Карты не возвращаются. 6–10 дают свой номинал, валет — 2, дама — 3, король — 4, туз — 11. Два туза в начальной руке дают 21: набор владельца заканчивается, соперник продолжает.',
    'Бери карты или нажми «Хватит». Сумма до 21 включительно добавляется к общему счёту, перебор даёт 0. Побеждает большая сумма за четыре раздачи. Для будущих раздач резервируются по четыре карты: если свободные закончились, набор останавливается.',
    'Григорий может приписать себе 1–3 очка, не меняя карты и не скрывая перебор. После вскрытия можно один раз проверить счёт. Верное обвинение исправляет сумму, ошибочное отнимает 3 очка у тебя. Общий счёт может быть отрицательным.',
    'С Григорием на проверку и кнопку «Дальше» есть три минуты после вскрытия. Между раздачами опоздание означает поражение. После четвёртой раздачи кнопка «Результат», а по окончании срока результат фиксируется автоматически. Закрытие приложения не продлевает срок.',
    'Одна ставка на весь матч: списывается перед первой раздачей. Победа возвращает двойную ставку, ничья — исходную, поражение — ничего.',
    'Онлайн можно договориться о ставке при вызове. Соперник не может изменить счёт. Между раздачами оба подтверждают продолжение за 30 секунд, затем отсчёт 5 секунд. Готов только один — его техническая победа 21:0; никто — ничья 0:0. После четвёртой раздачи подтверждать продолжение не нужно.',
  ] : kind === 'darts' && engineVersion >= 9 && engineVersion <= 10
    ? dartsDoubleOutRules
    : kind === 'darts' && engineVersion < 9
      ? rules.darts.filter(p => !p.startsWith('После каждого хода мишень')).map(p => p.replace('501', '301'))
      : kind === 'battleship' && engineVersion < 15
        ? rules.battleship.map(p => p.replace('авианалёт на квадрат 2×2', 'залп 3×2 (можно повернуть)').replace('Авианалёт заряжается после пяти обычных выстрелов, в начале он недоступен. После использования заряд сбрасывается. ', '').replaceAll('Авианалёт', 'Залп').replaceAll('авианалёт', 'залп'))
        : rules[kind];
  const maneuverParagraphs = kind === 'battleship' && engineVersion >= 22
    ? paragraphs.map(p => p
      .replace('За ход выбери и подтверди одно действие: выстрел, авианалёт на квадрат 2×2 или манёвр.', 'За ход выбери и подтверди выстрел или авианалёт на квадрат 2×2. Перед атакой можно выполнить доступный манёвр подлодки.')
      .replace('Авианалёт и манёвр всегда передают ход сопернику.', 'Авианалёт всегда передаёт ход сопернику.')
      .replace('Перенос расходует обычный манёвр и передаёт ход.', 'После манёвра ты можешь выстрелить. Время на ход не обновляется. Соперник не получает уведомление о перемещении.'))
    : paragraphs;
  const roundParagraphs = kind === 'ochko' && engineVersion >= 20
    ? maneuverParagraphs.map(p => p.replace('Матч состоит из четырёх раздач', 'Матч с Григорием состоит из пяти раздач, онлайн — из четырёх раздач').replace('за четыре раздачи.', 'за все раздачи матча.').replace('После четвёртой раздачи кнопка', 'После пятой раздачи кнопка'))
    : maneuverParagraphs;
  const displayedParagraphs = kind === 'ochko' && engineVersion >= 17
    ? roundParagraphs.map(p => p.replace('затем отсчёт 5 секунд', 'затем отсчёт 3 секунды').replace('Между раздачами опоздание означает поражение.', 'Между раздачами опоздание означает поражение. После «Дальше» — пауза 3 секунды перед новой раздачей.'))
    : roundParagraphs;
  return (
    <AccessibleModal
      cardClassName="bar-game-help"
      title={`Как играть: ${gameNames[kind]}`}
      onRequestClose={close}
      headerAction={gameClose(close)}
    >
      {notice && <p role="alert" className="modal-copy">{notice}</p>}
      {onRetry && <button className="btn btn--ghost" onClick={onRetry}>Повторить</button>}
      {displayedParagraphs.map((p) => (
        <p className="modal-copy" key={p}>
          {p}
        </p>
      ))}
      {kind !== 'ochko' && kind !== 'armwrestling' && kind !== 'battleship' && <p className="modal-copy">{timerRules}</p>}
    </AccessibleModal>
  );
}
export function GameResult({
  view,
  replay,
  back,
  busy = false,
}: {
  view: BarGameSnapshot;
  replay: () => void;
  back: () => void;
  busy?: boolean;
}) {
  const game = view.runtime.game;
  const finalScores = game.kind === 'ochko' ? game.series?.totals ?? game.scores : null;
  const technicalScore = game.kind === 'ochko' && game.series?.technical;
  const challengePenalty = game.kind === 'ochko' && game.series && !technicalScore
    ? Math.max(0, game.series.history.reduce((sum, round) => sum + round.awards[view.player], 0) - game.series.totals[view.player])
    : 0;
  const winner = game.winner;
  const outcome = winner === 'draw' ? 'draw' : winner === view.player ? 'win' : 'loss';
  const title = outcome === 'draw' ? 'Ничья' : outcome === 'win' ? 'Победа' : 'Поражение';
  const reason = view.duel?.disconnected?(outcome==='draw'?'Оба игрока потеряли связь.':'Игрок не вернулся за 60 секунд.'):
    view.runtime.reason === 'technical'
      ? view.duel?.stars && outcome === 'draw' ? 'Партия прервана из-за технической ошибки.'
        : view.stake ? 'Партию пришлось завершить. Ставка возвращена.' : 'Матч завершён по подтверждению продолжения.'
      : view.runtime.reason === 'inactivity'
        ? view.kind === 'armwrestling'
          ? 'Схватка завершена после 10 секунд бездействия.'
          : view.kind==='ochko' ? 'Время продолжения раздачи истекло.' : 'Партия завершена после двух пропусков хода подряд.'
        : view.runtime.reason === 'surrender'
          ? 'Один из участников сдался.'
          : null;
  return (
    <AccessibleModal
      title={title}
      onRequestClose={back}
      headerAction={gameClose(back)}
      cardClassName="bar-game-result bonus-game-preview-modal bonus-game-launch-modal"
    >
      <img
        className="bar-game-result__art"
        src={gameArt(
          view.kind,
          `${view.character ? 'character' : 'online'}-${outcome}`,
          view.character ?? undefined,
        )}
        alt={`${title}: ${view.character ? characterNames[view.character] : gameNames[view.kind]}`}
      />
      {!!view.duel?.stars&&outcome!=='win'&&<DuelOutcome stars={view.duel.stars} won={winner === 'draw' ? null : false}/>}
      {reason && <p className="modal-copy">{reason}</p>}
      {!view.character && <p className="modal-copy">
        {outcome === 'draw'
            ? 'Партия закончилась вничью.'
            : outcome === 'win'
              ? 'Ты выиграл эту партию.'
              : 'Соперник выиграл эту партию.'}{' '}
        {outcome === 'win' && !!view.duel?.stars && <DuelOutcome stars={view.duel.stars} won />}
      </p>}
      {outcome !== 'draw' && view.stake && view.stake.payout !== null && (
        <div className="bar-ochko-earned" data-loss={view.stake.payout < view.stake.amount} aria-label="Изменение баланса звёзд">
          <Star style={{ color: currencyStarColor }} size={24} fill="currentColor" aria-hidden="true" />
          <strong>{view.stake.payout > view.stake.amount ? '+' : view.stake.payout < view.stake.amount ? '−' : ''}{Math.abs(view.stake.payout - view.stake.amount)}</strong>
        </div>
      )}
      {finalScores && <p className="bar-game-result__score" aria-label="Итоговый счёт"><span>{technicalScore ? 'Технический счёт:' : 'Счёт:'}</span><strong>{finalScores[view.player]} : {finalScores[view.player === 0 ? 1 : 0]}</strong>{game.kind === 'ochko' && !!game.series?.history.length && <span className="bar-game-result__rounds">({technicalScore ? 'раздачи: ' : ''}{game.series.history.map(round => `${round.awards[view.player]}:${round.awards[view.player === 0 ? 1 : 0]}`).join(', ')})</span>}</p>}
      {challengePenalty > 0 && <p className="modal-copy">Штраф за проверку счёта: −{challengePenalty}</p>}
      {game.kind === 'battleship' && <NavalResult game={game} player={view.player}/>}
      {view.character ? <VisitorGameGate character={view.character} variant="result" onBack={back}
        greeting={reason ? '«Заглядывай, когда будет больше времени на игру.»' : gameCopy[view.kind][outcome]}>
        <div className="modal-actions visitor-game-actions">
          <button className="modal-primary btn btn--cta" onClick={replay} disabled={busy}>Повторить</button>
          <button className="btn btn--ghost" onClick={back}>Вернуться в бар</button>
        </div>
      </VisitorGameGate> : <div className="modal-actions duel-result-actions">
          {view.participants[1-view.player]?.userId&&<Rematch lost={outcome === 'loss'} userId={view.participants[1-view.player]!.userId} kind={view.kind} stars={view.duel?.stars??0}/>}
          <button className="modal-primary btn btn--cta" onClick={back}>
            Вернуться в бар
          </button>
      </div>}
    </AccessibleModal>
  );
}

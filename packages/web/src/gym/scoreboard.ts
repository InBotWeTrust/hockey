import { bench, treadmill } from '@hockey/game-core';

// Keep the scoreboard out of the React render loop.
export function scoreboard(root: HTMLElement) {
  const get = (id: string) => root.querySelector<HTMLElement>('#' + id)!;
  const counter = get('counter'),
    clock = get('clock'),
    timer = get('timer'),
    combo = get('combo'),
    notice = get('notice'),
    callout = get('callout'),
    tips = get('tips');
  const put = (el: HTMLElement, v: string) => {
    if (el.textContent !== v) el.textContent = v;
  };
  function hint(title: string, text: string, tone: string) {
    put(callout, title);
    put(tips, text);
    if (notice.dataset.tone !== tone) notice.dataset.tone = tone;
  }
  const pull = get('pull'),
    muscle = get('muscleFill'),
    value = get('muscleValue');
  function press(g: bench.PressState) {
    const phase = g.phase,
      lifting = phase === 'lift',
      down = phase === 'lower';
    const left = phase === 'ready' ? bench.limit : lifting ? Math.max(0, bench.limit - g.age) : 0;
    put(counter, g.reps + ' / ' + g.goal);
    put(clock, down ? '✓' : (Math.ceil(left * 10) / 10).toFixed(1).replace('.', ',') + ' с');
    put(combo, g.weight + ' кг');
    const danger = lifting && left < 0.8;
    timer.dataset.tone = danger ? 'danger' : 'success';
    const [title, tip, button] = {
      ready: ['Жим штанги', 'Быстро нажимай на кнопку', 'ЖАТЬ'],
      lift: bench.stuck(g)
        ? ['Мёртвая точка', 'Жми чаще, пока гриф в зоне', 'БЫСТРЕЕ!']
        : [danger ? 'Дожимай!' : 'Жим № ' + (g.reps + 1), 'Подними гриф до линии', 'ЖАТЬ'],
      lower:
        g.reps === g.goal
          ? ['Цель достигнута', 'Все жимы выполнены', 'Готово']
          : ['Есть!', 'Готовься к следующему жиму', 'Готовься'],
      fall: [g.exhausted ? 'Не хватило сил' : 'Время вышло', 'Тренировка завершена', 'Готово'],
      done: ['Готово', '', 'Итог'],
    }[phase];
    hint(title!, tip!, down ? 'success' : danger ? 'danger' : '');
    put(pull, button!);
    pull.dataset.action = down
      ? 'finish'
      : phase === 'fall'
        ? 'break'
        : bench.stuck(g)
          ? 'burst'
          : 'press';
    muscle.style.transform = 'scaleX(' + g.height + ')';
    put(value, Math.floor(g.height * 100) + '%');
    const age = g.age - g.impactAt,
      hard = g.impact > 2.42;
    if ((down || phase === 'fall') && g.impact && age >= 0 && age < (hard ? 0.3 : 0.18)) {
      if (!root.dataset.impact) {
        root.style.setProperty(
          '--impact',
          Math.min(6.7, Math.max(0.55, g.impact * (hard ? 1.18 : 0.9) * Math.sqrt(g.weight / 70))) +
            'px',
        );
        root.style.setProperty('--offset', -age + 's');
        root.dataset.impact = hard ? 'hard' : 'soft';
      }
    } else if (root.dataset.impact) delete root.dataset.impact;
  }
  const heart = get('heart'),
    breath = get('breath'),
    breathing = get('breathing'),
    track = get('pulseTrack');
  function run(g: treadmill.RunState) {
    const left = Math.ceil(g.duration - g.time);
    put(counter, Math.floor(g.distance) + ' м');
    put(clock, Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'));
    put(combo, String(g.success));
    timer.dataset.tone = left <= 4 ? 'danger' : left <= 10 ? 'warning' : 'success';
    const slope = treadmill.incline(g),
      next = g.stages[g.stage + 1];
    const warn = (g.adaptive ? g.recovering : g.pulse >= 165);
    let title = 'Нажми на любой след',
      tip = 'Дальше чередуй ноги';
    if (g.started) {
      title = slope ? 'Подъём · ' + slope + '%' : 'Ровная дорожка';
      tip =
        g.speed * 3.6 < g.pace
          ? 'Ускорься до ' + g.pace + ' км/ч'
          : 'Держи темп · цель ' + g.pace + ' км/ч';
      if (g.speedLimit * 3.6 < g.pace && g.speed >= g.speedLimit * 0.98)
        tip = 'Держи ритм · ты на пределе';
      if (g.time >= g.stages[5]!.start) {
        title = 'Финишная прямая';
        tip = 'Осталось ' + left + ' с';
      } else if (next && next.slope !== slope && next.start - g.time < 1.6)
        tip = next.slope ? 'Дальше наклон ' + next.slope + '%' : 'Впереди ровный участок';
      if (warn || g.breathless)
        tip = g.breathless ? 'Снизь пульс ниже 150' : 'Пульс высокий · сбавь темп';
      if (g.stride < 0.9 && g.time - g.lastStep < 0.5) tip = 'Подожди, пока след опустится';
    }
    const prompts: Record<string, [string, string]> = {
      offer: ['Выбери темп', 'Для рывка выбери золотой след'],
      jump: ['Прыжок', 'Нажми на оба следа или пробел'],
      hill: ['Подъём · ' + slope + '%', 'Тяни след вниз по стрелке'],
      burst: ['Рывок · ' + (6 - g.remaining) + '/6', 'Лови золотые следы подряд'],
      rest: ['Восстановление', 'Шагай реже'],
      finish: ['Финишный рывок', 'Осталось ' + left + ' с'],
    };
    if (prompts[g.drill]) [title, tip] = prompts[g.drill]!;
    if (g.drill === 'run' && g.time < g.until && g.feedback === 'Серия!') title = 'Рывок удался!';
    if (g.recovering) {
      if (g.drill === 'offer') tip = 'Нажми на белый след без рывка';
      else if (g.drill === 'run' || g.drill === 'finish') {
        title = g.breathless ? 'Одышка · снизь пульс ниже 150' : 'Сбавь темп';
        tip = 'Нажми, когда кольцо позеленеет';
      }
    }
    hint(title, tip, g.breathless ? 'danger' : warn ? 'warning' : 'success');
    const state = !g.started
      ? 'Готов к старту'
      : g.stride < 0.9 && g.time - g.lastStep < 0.5
        ? 'Слишком часто'
        : g.breathless
          ? g.effort < 2.05
            ? 'Восстановление'
            : 'Одышка · медленнее'
          : warn
            ? 'Сбавь темп'
            : g.time - g.lastStep > 1
              ? 'Передышка'
              : g.effort > 2.8
                ? 'Спринт'
                : g.effort > 1.85
                  ? 'Ровный бег'
                  : 'Лёгкий бег';
    put(heart, '♥ ' + Math.round(g.pulse));
    put(breathing, state);
    breath.dataset.level = g.breathless ? 'red' : warn ? 'yellow' : 'normal';
    track.style.setProperty('--pulse', Math.min(100, 8 + ((g.pulse - 70) * 92) / 130) + '%');
  }
  return { press, run };
}

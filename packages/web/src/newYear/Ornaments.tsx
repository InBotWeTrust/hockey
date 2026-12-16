const colors = ['Красный', 'Голубой', 'Золотой'];

export function Ornament({ level }: { level: number }) {
  return (
    <i role="img" aria-label={colors[level - 1] + ' шар'} className={'ny-ball ny-ball--' + level} />
  );
}

export function TreeOrnaments({ cleared }: { cleared: Set<number> }) {
  return (
    <>{[1, 2, 3].map((level) => cleared.has(level) && <Ornament key={level} level={level} />)}</>
  );
}

export function ornamentStory(level: number, final: boolean) {
  return final
    ? 'Золотой шар на месте! Ёлка наряжена, а каток в Великом Устюге теперь твой. Выбирай его домашней площадкой.'
    : colors[level - 1] +
        ' шар уже на ёлке! ' +
        (level === 1 ? 'Осталось повесить ещё два.' : 'Осталось повесить золотой шар.');
}

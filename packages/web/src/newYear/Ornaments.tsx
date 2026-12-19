const colors = ['Красный', 'Голубой', 'Золотой'];

// Percentages of the tree button. Keep the lower right clear of the street lamp.
const branches = [
  [32, 34],
  [65, 50],
  [38, 68],
  [52, 24],
  [21, 57],
  [60, 60],
  [49, 45],
  [26, 76],
  [62, 37],
  [48, 57],
  [38, 26],
  [18, 66],
  [56, 74],
  [70, 43],
  [30, 48],
  [46, 17],
  [74, 56],
  [47, 36],
  [51, 67],
  [34, 59],
] as const;

export function Ornament({
  level,
  index,
  arriving,
}: {
  level: number;
  index?: number;
  arriving?: boolean;
}) {
  let style;
  if (index !== undefined) {
    const [x, y] = branches[index % branches.length]!;
    const layer = Math.floor(index / branches.length) % 4;
    const dx = [0, 5, -4, 2][layer]!;
    const dy = [0, 2, 2, -3][layer]!;
    style = { left: x + dx + '%', top: y + dy + '%' };
  }
  return (
    <i
      role="img"
      aria-label={colors[level - 1] + ' шар'}
      className={'ny-ball ny-ball--' + level}
      data-arriving={arriving || undefined}
      style={style}
    />
  );
}

export function TreeOrnaments({ ornaments, arriving }: { ornaments: number[]; arriving?: number }) {
  // Older ornaments at exactly the same coordinates are fully covered.
  const start = Math.max(0, ornaments.length - branches.length * 4);
  return (
    <>
      {ornaments.slice(start).map((level, i) => (
        <Ornament
          key={start + i}
          index={start + i}
          level={level}
          arriving={arriving === start + i}
        />
      ))}
    </>
  );
}

export function ornamentStory(level: number, final: boolean) {
  return final
    ? 'Ты выиграл спор с Дедом Морозом! Золотой шар уже на городской ёлке.'
    : colors[level - 1] + ' шар уже на ёлке! Загляни на карту, чтобы увидеть его.';
}

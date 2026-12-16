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

export function Ornament({ level, index }: { level: number; index?: number }) {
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
      style={style}
    />
  );
}

export function TreeOrnaments({ ornaments }: { ornaments: number[] }) {
  // Older ornaments at exactly the same coordinates are fully covered.
  const start = Math.max(0, ornaments.length - branches.length * 4);
  return (
    <>
      {ornaments.slice(start).map((level, i) => (
        <Ornament key={start + i} index={start + i} level={level} />
      ))}
    </>
  );
}

export function ornamentStory(level: number, final: boolean) {
  return final
    ? 'Золотой шар на ёлке! Каток в Великом Устюге теперь твой. Выбирай его домашней площадкой.'
    : colors[level - 1] + ' шар уже на ёлке! Загляни на карту, чтобы увидеть его.';
}

export function OrnamentReward({ level, preview = false }: { level: number; preview?: boolean }) {
  const name = colors[level - 1]!.toLowerCase() + ' шар';
  return (
    <span className="bonus-game-result-reward-value ny-ball-reward">
      <span aria-hidden="true">
        <Ornament level={level} />
      </span>
      {preview ? 'За каждую победу — ' + name : '+1 ' + name + ' на ёлку'}
    </span>
  );
}

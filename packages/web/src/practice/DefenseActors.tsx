import { PERSPECTIVE_GOAL_OPTIONS as goal } from '../game/PlayView';
import { goalLine, netHeight, netWidth } from './geometry';

export function Net({ x }: { x: number }) {
  return (
    <image
      href={goal.spriteUrl}
      x={x - netWidth / 2}
      y={goalLine - netHeight}
      width={netWidth}
      height={netHeight}
    />
  );
}

export function DefenseExample() {
  return (
    <svg
      viewBox={[-netWidth / 2, goalLine - netHeight - 6, netWidth, netWidth].join(' ')}
      width="100%"
      aria-hidden="true"
    >
      <Net x={0} />
      <g transform={`translate(5 ${goalLine + 4}) rotate(-12)`}>
        <path d="M-18 0v9a18 7 0 0 0 36 0V0" fill="#0b1019" />
        <path d="M-14 3v9m4-8v10m4-10v10" stroke="#424c5c" strokeWidth="2" />
        <ellipse rx="18" ry="7" fill="#293343" stroke="#0b1019" strokeWidth="2" />
        <path d="M-15 -1Q-9 -6 6 -5" fill="none" stroke="#8391a4" strokeWidth="2" />
      </g>
    </svg>
  );
}

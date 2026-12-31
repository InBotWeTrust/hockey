import { useId } from 'react';
import { puckGeometry } from '../game/renderer/Puck';
import { PERSPECTIVE_PUCK_OPTIONS as options } from '../game/perspectiveActors';
import { TRAINING_STREET_PLAYER_OPTIONS as coach } from '../game/PlayView';
import { formation, type defense } from './motion';

// Recolour the blue fabric on the street skater without tinting white tape or black skates.
const kits = [
  '0 0 2.2 0 0  0 1 0 0 0  1 0 0 0 0  0 0 0 1 0',
  '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0',
  '1 0 0 0 0  0 0 1.55 0 0  0 1.65 0 0 0  0 0 0 1 0',
  '0 0 2.5 0 0  0 0 1.45 0 0  1 0 0 0 0  0 0 0 1 0',
  '0 0 1.25 0 0  0 1.15 0 0 0  0 0 1.7 0 0  0 0 0 1 0',
];
const spares = [
  [83, 370],
  [97, 374],
  [88, 380],
  [478, 366],
  [489, 375],
  [465, 377],
] as const;
const { body, shadow } = puckGeometry(1, options.radiusScaleX!, options.radiusScaleY!);
const fill = (value: number) => '#' + value.toString(16).padStart(6, '0');

export function Puck({caught = false}: {caught?: boolean}) {
  return (
    <g data-game-puck="">
      {!caught && <ellipse
        cx={shadow.x}
        cy={shadow.y}
        rx={shadow.rx}
        ry={shadow.ry}
        fill={fill(shadow.color)}
        opacity=".12"
      />}
      <ellipse rx={body.rx} ry={body.ry} fill={fill(body.color)} />
    </g>
  );
}

export function Shooters({ count }: { count: number }) {
  const id = useId();
  return (
    <>
      <defs>
        {kits.map((values, i) => (
          <filter key={i} id={id + i} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={values} />
          </filter>
        ))}
      </defs>
      {spares.map(([x, y]) => (
        <g key={x} data-spare="" transform={`translate(${x} ${y})`}>
          <Puck />
        </g>
      ))}
      {formation(count).map(({ x, y, scale, kit, hand }, i) => {
        const dx = hand === 'right' ? -40 : 40;
        return (
          <g key={kit} data-shooter={i} transform={`translate(${x} ${y})`}>
            <g transform={`scale(${scale})`}>
              <ellipse cx={dx} rx="37" ry="5" cy="21" fill="#172c441f" />
              <g filter={`url(#${id + kit})`}>
                <image
                  href={coach.spriteUrls?.[hand]}
                  x={dx - 50}
                  y="-82"
                  width="100"
                  height="107"
                />
              </g>
            </g>
            <g data-puck="">
              <Puck />
            </g>
          </g>
        );
      })}
    </>
  );
}

type Frame = ReturnType<ReturnType<typeof defense>>;

export function animateShooters(group: SVGGElement) {
  const pucks = group.querySelectorAll('[data-puck]');
  return (f: Frame, ms: number) => {
    pucks.forEach((puck, i) => {
      const passing = i === f.source && ms >= f.passAt;
      const receiving = i === f.shooter && f.source !== f.shooter && ms >= f.release - 35;
      const hidden = (passing || receiving) && ms < f.impact;
      if (hidden) puck.setAttribute('visibility', 'hidden');
      else if (puck.hasAttribute('visibility')) puck.removeAttribute('visibility');
    });
  };
}

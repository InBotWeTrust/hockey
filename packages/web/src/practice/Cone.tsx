import { useId } from 'react';

export function ConeShade({ id = 'slalom-shade' }: { id?: string }) {
  return (
    <defs>
      <linearGradient id={id}>
        <stop stopColor="#0d193a" stopOpacity=".3" />
        <stop offset=".38" stopColor="#fff" stopOpacity=".4" />
        <stop offset=".65" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#0d193a" stopOpacity=".4" />
      </linearGradient>
    </defs>
  );
}

export function ConeBody({
  shadow = true,
  shadeId = 'slalom-shade',
}: {
  shadow?: boolean;
  shadeId?: string;
}) {
  return (
    <>
      {shadow && <ellipse rx="17" ry="4" fill="#192f4c38" />}
      <path
        d="M-14 -3 L-8 -7 H8 L14 -3 V0 H-14Z"
        fill="currentColor"
        stroke="#fff"
        strokeWidth="1.5"
      />
      <path d="M-10 -4 L-3 -32 Q0 -34 3 -32 L10 -4 Q0 0 -10 -4" fill="currentColor" />
      <path d="M-5 -23 Q0 -21 5 -23 L7 -16 Q0 -14 -7 -16Z" fill="white" />
      <path d="M-10 -4 L-3 -32 Q0 -34 3 -32 L10 -4 Q0 0 -10 -4" fill={`url(#${shadeId})`} />
    </>
  );
}

export function ConeExample({ single }: { single: boolean }) {
  const shadeId = useId();
  return (
    <svg viewBox={single ? '-19 -34 38 38' : '0 0 56 56'} color="#ff6007">
      <ConeShade id={shadeId} />
      {!single && (
        <g data-cone="" transform="translate(39 33) scale(.94)">
          <ConeBody shadeId={shadeId} />
        </g>
      )}
      <g data-cone="" transform={single ? undefined : 'translate(17 51)'}>
        <ConeBody shadeId={shadeId} />
      </g>
    </svg>
  );
}

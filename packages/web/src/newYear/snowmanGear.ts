export function helmet(c: CanvasRenderingContext2D) {
  const red = c.createLinearGradient(0, -14, 0, 9);
  red.addColorStop(0, '#ff7460');
  red.addColorStop(0.4, '#ce1725');
  red.addColorStop(1, '#6b1022');
  c.strokeStyle = '#46142a';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(-15, 8);
  c.bezierCurveTo(-20, -19, 18, -22, 16, 6);
  c.lineTo(13, 11);
  c.lineTo(9, 10);
  c.lineTo(8, 3);
  c.lineTo(-8, 3);
  c.lineTo(-10, 10);
  c.closePath();
  c.fillStyle = red;
  c.fill();
  c.stroke();
  c.beginPath();
  c.ellipse(0, 5, 13, 3, 0, 0, Math.PI * 2);
  c.fillStyle = '#271930';
  c.fill();
  c.strokeStyle = '#ff9986';
  c.lineWidth = 1;
  for (const y of [0, 3]) {
    c.beginPath();
    c.moveTo(-15, y);
    c.quadraticCurveTo(0, y - 3, 15, y);
    c.stroke();
  }
  c.strokeStyle = '#ffe0a2';
  c.translate(0, -7);
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.moveTo(-4, 0);
    c.lineTo(4, 0);
    c.stroke();
    c.rotate(Math.PI / 3);
  }
}

export function scarf(c: CanvasRenderingContext2D) {
  c.lineCap = 'round';
  for (const [color, w] of [
    ['#76132e', 10],
    ['#cf1731', 8],
    ['#ff6262', 2],
  ] as const) {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(-19, 4);
    c.bezierCurveTo(1, -10, 14, 9, 24, -3);
    c.stroke();
  }
  c.strokeStyle = '#ffe2a5';
  c.lineWidth = 2;
  for (const x of [-15, -11, 15, 19]) {
    c.beginPath();
    c.moveTo(x - 1, -3);
    c.lineTo(x + 2, 4);
    c.stroke();
  }
}

function tornScarf(c: CanvasRenderingContext2D, split: number) {
  for (const side of [-1, 1]) {
    c.save();
    c.translate(side * 23 * split, (side * 8 - 13 * Math.sin(Math.PI * split)) * split);
    c.rotate(side * split * 0.86);
    c.beginPath();
    c.moveTo(0, -12);
    for (let y = -9; y <= 12; y += 3) c.lineTo(y % 2 ? 2 : -2, y);
    c.lineTo(side * 32, 12);
    c.lineTo(side * 32, -12);
    c.closePath();
    c.clip();
    scarf(c);
    c.restore();
  }
}

export function glove(c: CanvasRenderingContext2D, right: boolean, radius = 7) {
  const scale = radius / 12;
  c.scale(right ? -scale : scale, scale);
  c.strokeStyle = '#510e20';
  c.lineWidth = 1.3;
  const red = c.createLinearGradient(-9, -7, 8, 7);
  red.addColorStop(0, '#ff6861');
  red.addColorStop(0.52, '#d0182e');
  red.addColorStop(1, '#75091d');
  function pad(x: number, y: number, w: number, h: number, fill: string | CanvasGradient) {
    c.fillStyle = fill;
    c.beginPath();
    c.roundRect(x, y, w, h, Math.min(w, h) * 0.4);
    c.fill();
    c.stroke();
  }
  pad(-9, -10, 17, 17, red);
  for (let i = 0; i < 3; i++) pad(-9 + i * 5, -10, 5, 10, red);
  pad(5, -4, 6, 10, red);
  pad(-10, 5, 19, 7, red);
  c.fillStyle = '#ffe1a0';
  c.fillRect(-8, 7, 15, 1.4);
  c.fillRect(-3, 1, 5, 1.3);
  c.fillRect(-1, -1, 1.3, 5);
}

export function trailingScarf(c: CanvasRenderingContext2D, age: number, dx: number, dy: number) {
  const wave = Math.sin(age * 40) * 5;
  c.save();
  c.rotate(Math.atan2(dx, -dy));
  c.lineCap = 'round';
  for (const [color, width] of [
    ['#771432', 8],
    ['#db2137', 6],
    ['#ff7b71', 1.5],
  ] as const) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(-4, 1);
    c.bezierCurveTo(-8 + wave, 13, 9 - wave, 20, wave, 32);
    c.stroke();
  }
  c.strokeStyle = '#ffe3a2';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(wave - 3, 30);
  c.lineTo(wave + 3, 31);
  c.stroke();
  c.strokeStyle = '#cf142c';
  c.lineWidth = 4;
  c.beginPath();
  c.ellipse(0, 0, 7, 5, 0, Math.PI, Math.PI + Math.PI * 2 * Math.min(1, age / 0.09));
  c.stroke();
  c.restore();
}

export function drawPiece(
  c: CanvasRenderingContext2D,
  p: { kind: string; x: number; y: number; angle: number; radius: number; split?: number },
) {
  function dot(x: number, y: number, r: number, color: string | CanvasGradient) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  c.save();
  c.translate(p.x, p.y);
  c.rotate(p.angle);
  c.lineWidth = 1.2;
  c.lineJoin = 'round';
  const r = p.radius;
  if (p.kind === 'helmet' || p.kind === 'bucket') {
    helmet(c);
  } else if (p.kind === 'scarf') {
    if (p.split === undefined) scarf(c);
    else tornScarf(c, p.split);
  } else if (p.kind === 'leftGlove' || p.kind === 'rightGlove') {
    glove(c, p.kind === 'rightGlove', p.radius);
  } else if (p.kind === 'carrot') {
    c.fillStyle = '#ff8728';
    c.strokeStyle = '#aa4611';
    c.beginPath();
    c.moveTo(-8, -4);
    c.lineTo(10, 0);
    c.lineTo(-8, 4);
    c.closePath();
    c.fill();
    c.stroke();
  } else {
    const snow = c.createRadialGradient(-r * 0.34, -r * 0.45, 1, 0, 0, r);
    snow.addColorStop(0, '#fff');
    snow.addColorStop(0.54, '#f4fcff');
    snow.addColorStop(1, '#91adcf');
    dot(0, 0, r, snow);
    c.strokeStyle = '#566c95';
    c.stroke();
    for (let i = 0; i < 22; i++) {
      const d = r * (0.25 + (0.67 * (i % 7)) / 7);
      dot(Math.cos(i * 2.4) * d, Math.sin(i * 2.4) * d, 0.85, i % 2 ? '#ffffffb0' : '#658dc033');
    }
    if (p.kind === 'head') {
      for (const x of [-5, 5]) {
        dot(x, -4, 2.1, '#191a32');
        dot(x - 0.5, -4.6, 0.65, 'white');
      }
      for (let i = -2; i <= 2; i++) dot(i * 3, 7 - i * i * 0.7, 1.15, '#252742');
      dot(0, 0, 1.5, '#995632');
    } else if (p.kind === 'middle') {
      for (const y of [-6, 5]) dot(0, y, 2.6, '#303448');
    }
  }
  c.restore();
}

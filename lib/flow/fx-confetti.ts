/**
 * Closed-form confetti burst engine adapted for nfa `[flow]` completion moments.
 * Deterministic physics per throw — zero per-frame state drift, sleeps cleanly when idle.
 */

const INKS_EMERALD = [
  'rgb(52, 211, 153)',
  'rgb(16, 185, 129)',
  'rgb(110, 231, 183)',
  'rgb(96, 165, 250)',
  'rgb(167, 139, 250)',
  'rgb(244, 180, 122)',
];

const COUNT = 64;
const LIFE = 2.6;
const DRAG = 2.05;
const FALL = 580;

const hash = (i: number, n: number) => {
  const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

const PIECES = Array.from({ length: COUNT }, (_, i) => {
  const a = hash(i, 1) * Math.PI * 2;
  const speed = 300 + hash(i, 2) * 680;
  return {
    vx: Math.cos(a) * speed * 0.85,
    vy: Math.sin(a) * speed - 240,
    w: 4.5 + hash(i, 3) * 4.5,
    h: 2.8 + hash(i, 4) * 3,
    round: hash(i, 5) > 0.78,
    turn: (hash(i, 6) - 0.5) * 14,
    flip: 5 + hash(i, 7) * 9,
    phase: hash(i, 8) * Math.PI * 2,
    sway: 8 + hash(i, 9) * 18,
    late: hash(i, 10) * 0.1,
    ink: INKS_EMERALD[i % INKS_EMERALD.length],
  };
});

export interface ConfettiBurst {
  startMs: number;
  x: number;
  y: number;
}

export function drawConfettiBursts(
  ctx: CanvasRenderingContext2D,
  bursts: readonly ConfettiBurst[],
  nowMs: number,
  width: number,
  height: number
): boolean {
  let active = false;
  for (const burst of bursts) {
    const t = (nowMs - burst.startMs) / 1000;
    if (t <= 0 || t >= LIFE) continue;
    active = true;

    for (const p of PIECES) {
      const s = t - p.late;
      if (s <= 0) continue;
      const reach = (1 - Math.exp(-DRAG * s)) / DRAG;
      const px =
        burst.x +
        p.vx * reach +
        Math.sin(s * 2.6 + p.phase) * p.sway * Math.min(s, 1);
      const py = burst.y + p.vy * reach + (FALL * (s - reach)) / DRAG;
      if (py > height + 24 || px < -24 || px > width + 24) continue;

      const fade = Math.min(1, s / 0.08) * Math.min(1, (LIFE - t) / 0.8);
      ctx.globalAlpha = fade;
      ctx.fillStyle = p.ink;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(p.phase + p.turn * reach * 2);
      ctx.scale(1, Math.cos(s * p.flip + p.phase));
      if (p.round) {
        ctx.beginPath();
        ctx.arc(0, 0, p.h * 0.75, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
  return active;
}

export const CONFETTI_LIFE_MS = LIFE * 1000;

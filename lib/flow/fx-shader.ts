/**
 * Distilled light, shockwave ripple, and living nebula orb renderers for `[flow]`.
 *
 * Adapted from the iridescent chrome ripple (swipe-to-send) and pearl nebula orb
 * (spin-to-reveal) aesthetics, engineered to sleep at 0% CPU when idle and stay
 * crisp on both GPU and headless software renderers.
 */

export type RippleTone = 'handoff' | 'complete' | 'unlock';

export interface FlowRippleEvent {
  id: number;
  x: number;
  y: number;
  tone: RippleTone;
  startMs: number;
}

export const RIPPLE_DURATION_MS = 1050;

function drawIridescentRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  progress: number,
  tone: RippleTone,
  isPaper: boolean
) {
  // Ease out cubic for expanding wave crest
  const easeOut = 1 - Math.pow(1 - progress, 2.6);
  const fade =
    Math.min(1, progress / 0.12) * Math.pow(Math.max(0, 1 - progress), 1.35);
  if (fade <= 0.004) return;

  const maxRadius = tone === 'complete' ? 320 : tone === 'unlock' ? 230 : 280;
  const radius = 18 + easeOut * maxRadius;
  const thickness = Math.max(8, 56 * (1 - progress * 0.55));

  const palette =
    tone === 'complete'
      ? {
          a: isPaper ? 'rgba(16, 185, 129,' : 'rgba(52, 211, 153,',
          b: isPaper ? 'rgba(56, 189, 248,' : 'rgba(125, 211, 252,',
          c: isPaper ? 'rgba(139, 92, 246,' : 'rgba(196, 181, 253,',
        }
      : tone === 'unlock'
        ? {
            a: isPaper ? 'rgba(16, 185, 129,' : 'rgba(74, 222, 128,',
            b: isPaper ? 'rgba(45, 212, 191,' : 'rgba(94, 234, 212,',
            c: isPaper ? 'rgba(59, 130, 246,' : 'rgba(147, 197, 253,',
          }
        : {
            // Handoff launch: violet -> peach -> sky chrome (inspired by send-cta nebula)
            a: isPaper ? 'rgba(124, 58, 237,' : 'rgba(167, 139, 250,',
            b: isPaper ? 'rgba(236, 72, 153,' : 'rgba(244, 162, 152,',
            c: isPaper ? 'rgba(37, 99, 235,' : 'rgba(125, 211, 252,',
          };

  ctx.save();
  ctx.globalCompositeOperation = isPaper ? 'source-over' : 'lighter';

  // 1. Soft inner bloom glow right at launch
  if (progress < 0.55) {
    const coreFade = (1 - progress / 0.55) * fade * (isPaper ? 0.28 : 0.42);
    const coreGrad = ctx.createRadialGradient(x, y, 0, x, y, radius * 0.72);
    coreGrad.addColorStop(0, `${palette.a}${coreFade})`);
    coreGrad.addColorStop(0.55, `${palette.b}${coreFade * 0.45})`);
    coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.72, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Chromatic split shockwave ring (3 subtly offset spectral bands)
  const bands: Array<[number, string, number]> = [
    [-3.5, palette.a, isPaper ? 0.34 : 0.56],
    [0, palette.b, isPaper ? 0.3 : 0.48],
    [3.5, palette.c, isPaper ? 0.24 : 0.4],
  ];

  for (const [offset, colorPrefix, alphaScale] of bands) {
    const r = Math.max(2, radius + offset);
    const inner = Math.max(0, r - thickness);
    const outer = r + thickness * 0.6;
    const grad = ctx.createRadialGradient(x, y, inner, x, y, outer);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.52, `${colorPrefix}${(fade * alphaScale).toFixed(3)})`);
    grad.addColorStop(0.72, `rgba(255,255,255,${(fade * (isPaper ? 0.22 : 0.35)).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, outer, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Crisp specular leading rim
  ctx.strokeStyle = isPaper
    ? `rgba(255,255,255,${(fade * 0.6).toFixed(3)})`
    : `rgba(255,255,255,${(fade * 0.42).toFixed(3)})`;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();

  // 4. Four-point star flare near launch origin (distilled from send-cta star())
  if (progress < 0.48) {
    const sf = Math.sin((progress / 0.48) * Math.PI);
    const arm = 24 + sf * 44;
    ctx.translate(x, y);
    ctx.rotate(progress * 0.55);
    const starGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, arm);
    starGrad.addColorStop(0, `rgba(255,255,255,${(sf * 0.85).toFixed(3)})`);
    starGrad.addColorStop(0.28, `${palette.b}${(sf * 0.5).toFixed(3)})`);
    starGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = starGrad;

    // Horizontal & vertical tapered beams
    ctx.beginPath();
    ctx.ellipse(0, 0, arm, 2.4, 0, 0, Math.PI * 2);
    ctx.ellipse(0, 0, 2.4, arm * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawRipples(
  ctx: CanvasRenderingContext2D,
  ripples: readonly FlowRippleEvent[],
  nowMs: number,
  isPaper: boolean
): boolean {
  let active = false;
  for (const ripple of ripples) {
    const progress = (nowMs - ripple.startMs) / RIPPLE_DURATION_MS;
    if (progress < 0 || progress >= 1) continue;
    active = true;
    drawIridescentRing(ctx, ripple.x, ripple.y, progress, ripple.tone, isPaper);
  }
  return active;
}

/**
 * Draws a single frame of the living iridescent pearl/nebula orb for Brain / Thinking blocks
 * (distilled from gacha-gl.ts's folded teal-emerald-violet-pearl aesthetic into a super fast
 * zero-context-limit 2D procedural sphere so multiple Brain nodes can coexist effortlessly).
 */
export function drawBrainOrbFrame(
  ctx: CanvasRenderingContext2D,
  size: number,
  timeSec: number,
  completed: boolean,
  hovered: boolean,
  isPaper: boolean
) {
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.42;

  ctx.clearRect(0, 0, size, size);

  // Subtle ambient halo outside the orb
  const halo = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r * 1.28);
  if (completed) {
    halo.addColorStop(0, isPaper ? 'rgba(16,185,129,0.28)' : 'rgba(52,211,153,0.34)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    halo.addColorStop(0, isPaper ? 'rgba(99,102,241,0.22)' : 'rgba(129,140,248,0.30)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2);
  ctx.fill();

  // Clip to sphere
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  // Deep pearl base gradient
  const base = ctx.createRadialGradient(
    cx - r * 0.3,
    cy - r * 0.32,
    r * 0.08,
    cx,
    cy,
    r * 1.08
  );
  if (completed) {
    base.addColorStop(0, '#D1FAE5');
    base.addColorStop(0.42, '#34D399');
    base.addColorStop(0.78, '#0D9488');
    base.addColorStop(1, '#064E3B');
  } else {
    base.addColorStop(0, '#E0E7FF');
    base.addColorStop(0.38, '#818CF8');
    base.addColorStop(0.72, '#38BDF8');
    base.addColorStop(1, '#1E1B4B');
  }
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Drifting iridescent nebula clouds inside the sphere
  const speed = hovered ? 1.45 : 0.85;
  const t = timeSec * speed;
  const clouds = completed
    ? [
        { ox: Math.cos(t * 0.9) * r * 0.42, oy: Math.sin(t * 0.7) * r * 0.38, rad: r * 0.82, col: 'rgba(110,231,183,0.75)' },
        { ox: Math.sin(t * 0.6 + 2.1) * r * 0.45, oy: Math.cos(t * 0.8 + 1.2) * r * 0.4, rad: r * 0.75, col: 'rgba(45,212,191,0.62)' },
        { ox: Math.cos(t * 0.5 + 4.0) * r * 0.3, oy: Math.sin(t * 0.9 + 3.0) * r * 0.32, rad: r * 0.6, col: 'rgba(236,253,245,0.65)' },
      ]
    : [
        { ox: Math.cos(t * 0.85) * r * 0.44, oy: Math.sin(t * 0.65) * r * 0.36, rad: r * 0.85, col: 'rgba(232,121,249,0.58)' },
        { ox: Math.sin(t * 0.7 + 2.2) * r * 0.45, oy: Math.cos(t * 0.85 + 1.0) * r * 0.42, rad: r * 0.78, col: 'rgba(56,189,248,0.65)' },
        { ox: Math.cos(t * 0.6 + 4.3) * r * 0.35, oy: Math.sin(t * 0.75 + 2.7) * r * 0.35, rad: r * 0.64, col: 'rgba(110,231,183,0.55)' },
      ];

  ctx.globalCompositeOperation = 'screen';
  for (const c of clouds) {
    const cg = ctx.createRadialGradient(
      cx + c.ox,
      cy + c.oy,
      0,
      cx + c.ox,
      cy + c.oy,
      c.rad
    );
    cg.addColorStop(0, c.col);
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx + c.ox, cy + c.oy, c.rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Expressive subtle eyes (nod to spin-to-reveal's cute orb face when hovered!)
  ctx.globalCompositeOperation = 'source-over';
  const lookX = Math.sin(t * 0.9) * r * 0.08;
  const lookY = Math.cos(t * 0.6) * r * 0.04;
  const eyeGap = r * 0.22;
  const eyeY = cy - r * 0.04 + lookY;
  const eyeAlpha = hovered ? 0.92 : 0.68;

  ctx.fillStyle = `rgba(255,255,255,${eyeAlpha})`;
  if (completed) {
    // Happy curved arcs
    ctx.strokeStyle = `rgba(255,255,255,${eyeAlpha})`;
    ctx.lineWidth = Math.max(1.5, r * 0.11);
    ctx.lineCap = 'round';
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + sign * eyeGap + lookX, eyeY + r * 0.05, r * 0.11, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  } else {
    // Soft pill eyes
    for (const sign of [-1, 1]) {
      const ex = cx + sign * eyeGap + lookX;
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, r * 0.075, r * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Glass coat specular crescent along upper rim
  const crescent = ctx.createLinearGradient(cx - r, cy - r, cx + r * 0.4, cy + r * 0.2);
  crescent.addColorStop(0, 'rgba(255,255,255,0.68)');
  crescent.addColorStop(0.45, 'rgba(255,255,255,0.12)');
  crescent.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = crescent;
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.2, cy - r * 0.45, r * 0.58, r * 0.26, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Thin bright rim around sphere
  ctx.strokeStyle = completed
    ? 'rgba(167,243,208,0.65)'
    : 'rgba(224,231,255,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
  ctx.stroke();
}

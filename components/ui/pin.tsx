'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

/* ══ One-time code / PIN ══════════════════════════════════
   Four or six cells and a caret. Digits rise into their cells;
   a right code draws the cells together until they fuse into
   one capsule that says so, and a wrong one sends a shiver
   down the row and drains the digits out. */

function useGoo(blur = 3, cut = 24) {
  const id = `goo-${useId().replace(/:/g, '')}`;
  const goo = (
    <svg className="liq-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter
          id={id}
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="smear" />
          <feColorMatrix
            in="smear"
            type="matrix"
            values={`1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${cut} ${-(cut / 2)}`}
          />
        </filter>
      </defs>
    </svg>
  );
  return { id, url: `url(#${id})`, goo };
}

function subscribeReducedMotion(onChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

const POP_MS = 260;
const SHAKE_MS = 620;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

const MERGE = (() => {
  const k = 0.075;
  const zeta = 0.42;
  return { k, d: 1 - 2 * zeta * Math.sqrt(k) };
})();

type Phase = 'type' | 'check' | 'ok' | 'no';

interface FrameSnapshot {
  now: number;
  caretX: number;
  caretV: number;
  mergeM: number;
  shookAt: number;
  popAt: number[];
}

export interface OtpProps {
  /** Number of digits (4 or 6). */
  length?: 4 | 6;
  /** Demo fallback when onVerify is not provided. */
  answer?: 'Accept' | 'Reject';
  /** Cell corner radius in px. */
  corner?: number;
  /** Visual size preset. */
  size?: 'md' | 'lg';
  /** Surface tone: dark (space backdrop) or light (white card). */
  tone?: 'dark' | 'light';
  /** Text displayed inside the fused capsule when verified. */
  successLabel?: string;
  /** Auto-focus the invisible input on mount. */
  autoFocus?: boolean;
  /** Disable typing temporarily. */
  disabled?: boolean;
  /** Allow clicking the verified capsule to re-enter a code. */
  allowReopen?: boolean;
  /** Async or sync verifier called once all digits are entered. Return true to fuse, false to shake & clear. */
  onVerify?: (code: string) => Promise<boolean> | boolean;
  /** Called right after the verified capsule fuses. */
  onVerified?: (code: string) => void;
  /** Called when verification rejects. */
  onRejected?: () => void;
  /** Accessible label for the numeric input. */
  ariaLabel?: string;
  /** Optional data-testid for the input. */
  inputTestId?: string;
}

export function Otp({
  length = 4,
  answer = 'Accept',
  corner,
  size = 'lg',
  tone = 'dark',
  successLabel = 'Verified',
  autoFocus = false,
  disabled = false,
  allowReopen,
  onVerify,
  onVerified,
  onRejected,
  ariaLabel,
  inputTestId,
}: OtpProps = {}) {
  const n = length === 6 ? 6 : 4;
  const W = size === 'lg' ? 48 : 40;
  const H = size === 'lg' ? 56 : 48;
  const G = size === 'lg' ? 10 : 8;
  const CAP = size === 'lg' ? 168 : 144;
  const r = clamp(corner ?? (size === 'lg' ? 14 : 12), 0, H / 2);
  const rowW = n * W + (n - 1) * G;
  const canReopen = allowReopen ?? !onVerified;

  const still = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );

  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<Phase>('type');
  const [focus, setFocus] = useState(false);
  const [frame, setFrame] = useState<FrameSnapshot>(() => ({
    now: 0,
    caretX: W / 2,
    caretV: 0,
    mergeM: 0,
    shookAt: -10_000,
    popAt: [],
  }));

  const inputRef = useRef<HTMLInputElement | null>(null);
  const caretRef = useRef({ x: W / 2, v: 0 });
  const popAtRef = useRef<number[]>([]);
  const mergeRef = useRef({ m: 0, v: 0, to: 0 });
  const shookRef = useRef(-10_000);
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef(0);
  const mountedRef = useRef(true);
  const liveRef = useRef({ code, n, phase, still, W, G });

  useEffect(() => {
    liveRef.current = { code, n, phase, still, W, G };
  }, [code, n, phase, still, W, G]);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      if (mountedRef.current) fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  const wake = useCallback(() => {
    if (rafRef.current || typeof window === 'undefined') return;
    let prev = 0;

    const tick = (t: number) => {
      if (!mountedRef.current) {
        rafRef.current = 0;
        return;
      }

      const dt = prev ? clamp((t - prev) / 16.67, 0, 2.5) : 1;
      prev = t;
      let busy = false;
      const {
        code: c,
        n: count,
        phase: curPhase,
        still: reduced,
        W: cellW,
        G: gap,
      } = liveRef.current;

      // Caret on a spring with subtle give
      const target = Math.min(c.length, count - 1) * (cellW + gap) + cellW / 2;
      const k = caretRef.current;
      if (reduced) {
        k.x = target;
        k.v = 0;
      } else {
        k.v += (target - k.x) * 0.2 * dt;
        k.v *= Math.pow(0.62, dt);
        k.x += k.v * dt;
        if (Math.abs(target - k.x) < 0.05 && Math.abs(k.v) < 0.05) {
          k.x = target;
          k.v = 0;
        } else {
          busy = true;
        }
      }

      // Merge spring
      const mg = mergeRef.current;
      if (mg.m !== mg.to || mg.v !== 0) {
        if (reduced) {
          mg.m = mg.to;
          mg.v = 0;
        } else {
          mg.v += (mg.to - mg.m) * MERGE.k * dt;
          mg.v *= Math.pow(MERGE.d, dt);
          mg.m += mg.v * dt;
          if (Math.abs(mg.to - mg.m) < 0.0008 && Math.abs(mg.v) < 0.0008) {
            mg.m = mg.to;
            mg.v = 0;
          } else {
            busy = true;
          }
        }
      }

      if (curPhase === 'check' && !reduced) busy = true;
      if (t - shookRef.current < SHAKE_MS + 360) busy = true;
      if (popAtRef.current.some((at) => at !== undefined && t - at < POP_MS)) {
        busy = true;
      }

      setFrame({
        now: t,
        caretX: k.x,
        caretV: k.v,
        mergeM: mg.m,
        shookAt: shookRef.current,
        popAt: popAtRef.current.slice(),
      });

      rafRef.current = busy ? window.requestAnimationFrame(tick) : 0;
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      timers.forEach((id) => window.clearTimeout(id));
      timers.length = 0;
    };
  }, []);

  useEffect(() => {
    if (autoFocus && !disabled) {
      inputRef.current?.focus();
    }
  }, [autoFocus, disabled]);

  useEffect(() => {
    wake();
  }, [code, n, phase, wake]);

  const fuse = useCallback(
    (to: 0 | 1) => {
      mergeRef.current = { ...mergeRef.current, to };
      wake();
    },
    [wake]
  );

  const handleChange = (raw: string) => {
    if (phase !== 'type' || disabled) return;
    const next = raw.replace(/\D/g, '').slice(0, n);

    if (!still && next.length > code.length) {
      const t0 = performance.now();
      for (let i = code.length; i < next.length; i += 1) {
        popAtRef.current[i] = t0 + (i - code.length) * 45;
      }
      wake();
    }

    setCode(next);
    if (next.length < n) return;

    setPhase('check');
    liveRef.current = { ...liveRef.current, code: next, phase: 'check' };
    wake();

    const minBeat = new Promise<void>((resolve) => {
      later(resolve, still ? 0 : 340);
    });

    const verifyPromise = Promise.resolve()
      .then(() => (onVerify ? onVerify(next) : answer !== 'Reject'))
      .catch(() => false);

    void Promise.all([verifyPromise, minBeat]).then(([accepted]) => {
      if (!mountedRef.current) return;
      if (accepted) {
        setPhase('ok');
        liveRef.current = { ...liveRef.current, phase: 'ok' };
        fuse(1);
        inputRef.current?.blur();
        if (onVerified) {
          later(() => onVerified(next), still ? 0 : 620);
        }
      } else {
        setPhase('no');
        liveRef.current = { ...liveRef.current, phase: 'no' };
        shookRef.current = performance.now();
        wake();
        onRejected?.();
        later(() => {
          setCode('');
          setPhase('type');
          liveRef.current = { ...liveRef.current, code: '', phase: 'type' };
          inputRef.current?.focus();
          wake();
        }, SHAKE_MS + n * 45 + 160);
      }
    });
  };

  const reopen = () => {
    if (phase !== 'ok' || !canReopen) return;
    setCode('');
    setPhase('type');
    liveRef.current = { ...liveRef.current, code: '', phase: 'type' };
    fuse(0);
    inputRef.current?.focus();
  };

  const { now, caretX, caretV, mergeM: raw, shookAt, popAt } = frame;
  const m = clamp(raw, 0, 1);
  const em = m;
  const home = (i: number) => i * (W + G);
  const mid = (rowW - W) / 2;
  const since = now - shookAt;
  const shaking = phase === 'no' && since >= 0 && since < SHAKE_MS && !still;
  const shake = (i: number) =>
    shaking
      ? 5 *
        Math.exp(-since / 190) *
        Math.sin((since / 1000) * Math.PI * 2 * 10 + i * 0.55)
      : 0;
  const cellX = (i: number) => mix(home(i), mid, em) + shake(i);

  const pop = (i: number) => {
    const at = popAt[i];
    if (at === undefined) return 1;
    const u = (now - at) / POP_MS;
    return u > 0 && u < 1 ? 1 + 0.045 * Math.sin(Math.PI * u) : 1;
  };

  const breath = (i: number) => {
    if (phase !== 'check' || still) return pop(i);
    const u = ((now % 900) / 900) * (n + 2) - i;
    return 1 - 0.07 * (u > 0 && u < 2 ? Math.sin((u / 2) * Math.PI) : 0);
  };

  const over = raw - 1;
  const capW = CAP * smooth(0.3, 1, m) * (1 + Math.max(-0.12, over) * 0.9);
  const capSy = 1 - Math.max(-0.12, over) * 0.55;
  const cellR = mix(r, H / 2, smooth(0.15, 0.7, m));
  const typing = phase === 'type' && focus && !disabled;

  const { url, goo } = useGoo(size === 'lg' ? 3.5 : 3, 24);

  return (
    <div
      className="otp"
      data-phase={phase}
      data-tone={tone}
      data-size={size}
      data-focused={focus ? 'true' : 'false'}
    >
      <div className="otp-row" style={{ width: rowW, height: H }}>
        {/* Solid cells & capsule fused by the SVG goo filter */}
        <div
          className="otp-goo"
          aria-hidden="true"
          style={{ filter: still ? undefined : url }}
        >
          {Array.from({ length: n }, (_, i) => (
            <span
              key={i}
              className="otp-cell"
              style={{
                width: W,
                borderRadius: cellR,
                transform: `translateX(${cellX(i).toFixed(2)}px) scale(${breath(i).toFixed(3)})`,
              }}
            />
          ))}
          {capW > 0.5 && (
            <span
              className="otp-cell"
              style={{
                width: capW,
                borderRadius: H / 2,
                transform: `translateX(${((rowW - capW) / 2).toFixed(2)}px) scaleY(${capSy.toFixed(3)})`,
              }}
            />
          )}
        </div>

        {/* Digits rising into cells */}
        {Array.from({ length: n }, (_, i) => {
          const d = code[i];
          const x = cellX(i);
          const out =
            phase === 'no' && !still
              ? smooth(0, 1, (since - 300 - (n - 1 - i) * 45) / 220)
              : 0;
          return (
            <span
              key={i}
              className="otp-slot"
              style={{
                width: W,
                transform: `translateX(${x.toFixed(2)}px)`,
                opacity: 1 - smooth(0, 0.45, m),
              }}
            >
              {d && (
                <span
                  key={`${i}-${d}`}
                  className="otp-digit"
                  style={{
                    translate: `0 ${(out * 8).toFixed(2)}px`,
                    opacity: 1 - out,
                  }}
                >
                  {d}
                </span>
              )}
            </span>
          );
        })}

        {/* Caret stretched by velocity */}
        <i
          className="otp-caret"
          data-on={typing && code.length < n && m < 0.08}
          style={{
            transform: `translateX(${(caretX - 1).toFixed(2)}px) scaleX(${(1 + Math.min(5, Math.abs(caretV) * 0.9)).toFixed(3)})`,
          }}
        />

        {/* Fused capsule label */}
        <span
          className="otp-ok"
          style={{
            opacity: smooth(0.72, 1, m),
            scale: `${mix(0.92, 1, smooth(0.72, 1, m))}`,
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3.25 8.5L6.5 11.75L12.75 4.75"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {successLabel}
        </span>

        <input
          ref={inputRef}
          data-testid={inputTestId}
          className="otp-field"
          value={code}
          disabled={disabled}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onPointerDown={(e) => {
            if (phase === 'ok' && canReopen) {
              e.preventDefault();
              reopen();
            }
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
          maxLength={n}
          aria-label={
            phase === 'ok'
              ? canReopen
                ? `${successLabel}. Press to enter a new PIN`
                : successLabel
              : (ariaLabel ?? `${n}-digit PIN`)
          }
          spellCheck={false}
        />
      </div>
      {goo}
    </div>
  );
}

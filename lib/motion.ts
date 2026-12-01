export const spring = {
  snap: { type: 'spring' as const, stiffness: 520, damping: 40, mass: 0.8 },
  soft: { type: 'spring' as const, stiffness: 300, damping: 32, mass: 1 },
  morph: { type: 'spring' as const, stiffness: 360, damping: 38, mass: 1 },
};

export const ease = {
  out: [0.16, 1, 0.3, 1] as [number, number, number, number],
  inOut: [0.65, 0, 0.35, 1] as [number, number, number, number],
};

export const t = {
  press: 0.09,
  hover: 0.14,
  popIn: 0.2,
  popOut: 0.14,
  fade: 0.16,
  reduced: 0.12,
};

export const reducedTransition = {
  duration: t.reduced,
  ease: ease.out,
};

export function pickTransition<T>(normal: T, reduced: boolean | null) {
  return reduced ? reducedTransition : normal;
}

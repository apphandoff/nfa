'use client';

import { motion } from 'motion/react';

interface LogoMarkProps {
  size?: number;
  className?: string;
  layoutId?: string;
}

/**
 * Spec B3 logo mark: lowercase 'n' with detached right leg.
 * Single colour (currentColor), butt caps, stroke-width 5 on 48x48 viewBox.
 */
export function LogoMark({ size = 24, className, layoutId }: LogoMarkProps) {
  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={5}
      strokeLinecap="butt"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 40V22a12 12 0 0 1 24 0v3" />
      <path d="M36 33v7" />
    </svg>
  );

  if (layoutId) {
    return (
      <motion.span
        layoutId={layoutId}
        className="inline-flex shrink-0 items-center justify-center"
        style={{ width: size, height: size }}
      >
        {svg}
      </motion.span>
    );
  }

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      {svg}
    </span>
  );
}

interface LogoProps {
  markSize?: number;
  wordmarkSize?: number;
  showWordmark?: boolean;
  stacked?: boolean;
  tone?: 'light' | 'dark';
  layoutId?: string;
  className?: string;
}

export function Logo({
  markSize = 24,
  wordmarkSize = 18,
  showWordmark = true,
  stacked = false,
  tone = 'light',
  layoutId,
  className = '',
}: LogoProps) {
  const gap = stacked ? 16 : Math.round(markSize * 0.4);
  const toneClass = tone === 'dark' ? 'text-[#1A1A1C]' : 'text-[var(--text-1)]';

  return (
    <div
      className={`inline-flex items-center select-none ${toneClass} ${
        stacked ? 'flex-col' : 'flex-row'
      } ${className}`}
      style={{ gap }}
    >
      <LogoMark size={markSize} layoutId={layoutId} />
      {showWordmark && (
        <span
          className="font-display font-semibold leading-none whitespace-nowrap"
          style={{
            fontSize: Math.round(wordmarkSize * 1.18),
            lineHeight: stacked ? `${Math.round(wordmarkSize * 1.1)}px` : '1',
            letterSpacing: '-0.02em',
          }}
        >
          nfa
        </span>
      )}
    </div>
  );
}

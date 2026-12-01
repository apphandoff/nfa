'use client';

import { forwardRef } from 'react';
import { motion, type HTMLMotionProps, useReducedMotion } from 'motion/react';
import { t } from '@/lib/motion';

interface IconButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  label: string;
  variant?: 'glass' | 'ghost' | 'island' | 'row';
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<IconButtonProps['size']>, string> = {
  sm: 'h-8 w-8 min-w-[32px]',
  md: 'h-10 w-10 min-w-[40px] sm:h-9 sm:w-9 sm:min-w-[36px]',
  lg: 'h-11 w-11 min-w-[44px]',
};

const VARIANT_CLASSES: Record<NonNullable<IconButtonProps['variant']>, string> = {
  glass:
    'glass text-[var(--text-2)] hover:text-[var(--text-1)] rounded-full',
  ghost:
    'bg-transparent text-[var(--text-2)] hover:text-[var(--text-1)] hover:bg-[var(--row-hover)] rounded-full',
  island:
    'bg-[var(--island)] text-[var(--on-island)] rounded-full',
  row:
    'bg-[var(--row)] text-[var(--text-2)] hover:bg-[var(--row-hover)] hover:text-[var(--text-1)] rounded-full',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      label,
      variant = 'ghost',
      size = 'md',
      className = '',
      disabled,
      children,
      ...rest
    },
    ref
  ) {
    const reduced = useReducedMotion();

    return (
      <motion.button
        ref={ref}
        type="button"
        aria-label={label}
        disabled={disabled}
        whileTap={disabled || reduced ? undefined : { scale: 0.97 }}
        transition={{ duration: t.press }}
        className={`inline-flex shrink-0 items-center justify-center transition-colors duration-140 ease-out cursor-pointer disabled:opacity-40 disabled:pointer-events-none ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`}
        {...rest}
      >
        {children}
      </motion.button>
    );
  }
);

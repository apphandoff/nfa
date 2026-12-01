'use client';

import type { HTMLAttributes, ReactNode } from 'react';

interface GlassProps extends HTMLAttributes<HTMLDivElement> {
  strong?: boolean;
  refract?: boolean;
  children?: ReactNode;
}

export function Glass({
  strong = false,
  refract = false,
  className = '',
  children,
  ...rest
}: GlassProps) {
  return (
    <div
      className={`${strong ? 'glass-strong' : 'glass'} ${
        refract ? 'glass-refract' : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

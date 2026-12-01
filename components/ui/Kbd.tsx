interface KbdProps {
  children: React.ReactNode;
  className?: string;
}

export function Kbd({ children, className = '' }: KbdProps) {
  return (
    <kbd
      className={`inline-flex h-5 items-center justify-center rounded-[6px] border border-[var(--hairline)] px-1.5 font-mono text-[11px] leading-4 text-[var(--text-2)] select-none whitespace-nowrap ${className}`}
    >
      {children}
    </kbd>
  );
}

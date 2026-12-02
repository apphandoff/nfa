'use client';

import type {
  AgentModelId,
  ManualKindId,
  WorkKindId,
} from '@/lib/flow/types';

/**
 * Bespoke, crisp inline SVG brand marks for every AI model, work category,
 * and manual tool in the user's daily creative-agent stack.
 * Zero external image dependencies; adapts cleanly to both `space` and `paper` themes.
 */

export function AgentModelLogo({
  model,
  size = 20,
}: {
  model: AgentModelId;
  size?: number;
}) {
  if (model === 'claude-code' || model === 'claude-cowork') {
    const isCode = model === 'claude-code';
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Anthropic / Claude radial sunburst */}
        <g stroke="#D97757" strokeWidth="2.1" strokeLinecap="round">
          <line x1="12" y1="2.5" x2="12" y2="7.5" />
          <line x1="12" y1="16.5" x2="12" y2="21.5" />
          <line x1="2.5" y1="12" x2="7.5" y2="12" />
          <line x1="16.5" y1="12" x2="21.5" y2="12" />
          <line x1="5.2" y1="5.2" x2="8.8" y2="8.8" />
          <line x1="15.2" y1="15.2" x2="18.8" y2="18.8" />
          <line x1="18.8" y1="5.2" x2="15.2" y2="8.8" />
          <line x1="8.8" y1="15.2" x2="5.2" y2="18.8" />
        </g>
        {isCode ? (
          <circle cx="12" cy="12" r="2.2" fill="#D97757" />
        ) : (
          <circle cx="12" cy="12" r="2.6" fill="none" stroke="#F0A58A" strokeWidth="1.5" />
        )}
      </svg>
    );
  }

  if (
    model === 'gemini-chat' ||
    model === 'gemini-aistudio' ||
    model === 'gemini-antigravity'
  ) {
    const gradId = `gem-${model}`;
    const stops =
      model === 'gemini-antigravity'
        ? ['#A78BFA', '#60A5FA', '#34D399']
        : model === 'gemini-aistudio'
          ? ['#3B82F6', '#38BDF8', '#818CF8']
          : ['#4285F4', '#9B72CB', '#D96570'];
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={stops[0]} />
            <stop offset="52%" stopColor={stops[1]} />
            <stop offset="100%" stopColor={stops[2]} />
          </linearGradient>
        </defs>
        <path
          d="M12 2C12.65 7.45 16.55 11.35 22 12C16.55 12.65 12.65 16.55 12 22C11.35 16.55 7.45 12.65 2 12C7.45 11.35 11.35 7.45 12 2Z"
          fill={`url(#${gradId})`}
        />
        {model === 'gemini-antigravity' && (
          <circle cx="18.2" cy="5.8" r="2" fill="#34D399" />
        )}
        {model === 'gemini-aistudio' && (
          <rect x="16.5" y="16.5" width="4.5" height="4.5" rx="1.2" fill="#38BDF8" />
        )}
      </svg>
    );
  }

  if (model === 'openai-codex') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Clean hexagonal knot inspired by OpenAI / Codex */}
        <path
          d="M12 3.2L19.5 7.5V16.5L12 20.8L4.5 16.5V7.5L12 3.2Z"
          stroke="#10B981"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M9.6 10.2L7.4 12L9.6 13.8M14.4 10.2L16.6 12L14.4 13.8M12.8 9.2L11.2 14.8"
          stroke="#10B981"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // grok-bots
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx="12"
        cy="12"
        r="8.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeDasharray="36 10"
        strokeLinecap="round"
      />
      <path
        d="M5.5 18.5L18.5 5.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WorkKindIcon({
  kind,
  size = 14,
}: {
  kind: WorkKindId;
  size?: number;
}) {
  switch (kind) {
    case 'website':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1.5" y="2.5" width="13" height="11" rx="2.2" stroke="currentColor" strokeWidth="1.35" />
          <line x1="1.5" y1="5.8" x2="14.5" y2="5.8" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="3.8" cy="4.2" r="0.65" fill="currentColor" />
          <circle cx="5.8" cy="4.2" r="0.65" fill="currentColor" />
        </svg>
      );
    case 'video':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1.5" y="3" width="13" height="10" rx="2" stroke="currentColor" strokeWidth="1.35" />
          <path d="M6.7 5.8L10.6 8L6.7 10.2V5.8Z" fill="currentColor" />
        </svg>
      );
    case 'skill':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 1.8L9.6 6.4L14.2 8L9.6 9.6L8 14.2L6.4 9.6L1.8 8L6.4 6.4L8 1.8Z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'markdown':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.3" />
          <path d="M4.5 10.5V5.5L7 8.2L9.5 5.5V10.5M11.5 5.5V10.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'using-skills':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5.5 12.5L9.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="11.5" cy="11" r="2" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="4" cy="5" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'python':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M5.5 5.5V4C5.5 2.9 6.4 2 7.5 2H9.5C10.6 2 11.5 2.9 11.5 4V6.5C11.5 7.6 10.6 8.5 9.5 8.5H6.5C5.4 8.5 4.5 9.4 4.5 10.5V12C4.5 13.1 5.4 14 6.5 14H8.5C9.6 14 10.5 13.1 10.5 12V10.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="7.4" cy="4.2" r="0.7" fill="currentColor" />
          <circle cx="8.6" cy="11.8" r="0.7" fill="currentColor" />
        </svg>
      );
    case 'research':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="7.2" cy="7.2" r="4.5" stroke="currentColor" strokeWidth="1.35" />
          <path d="M10.7 10.7L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function ManualToolLogo({
  kind,
  size = 18,
}: {
  kind: ManualKindId;
  size?: number;
}) {
  switch (kind) {
    case 'github':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.48 2 2 6.59 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.55-1.14-4.55-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.36 9.36 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.25C22 6.59 17.52 2 12 2Z"
          />
        </svg>
      );
    case 'vercel':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 4L21.5 20H2.5L12 4Z" />
        </svg>
      );
    case 'figma':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M8.5 3.5H12V9H8.5A2.75 2.75 0 1 1 8.5 3.5Z" fill="#F24E1E" />
          <path d="M12 3.5H15.5A2.75 2.75 0 1 1 15.5 9H12V3.5Z" fill="#FF7262" />
          <path d="M8.5 9H12V14.5H8.5A2.75 2.75 0 1 1 8.5 9Z" fill="#A259FF" />
          <circle cx="14.75" cy="11.75" r="2.75" fill="#1ABCFE" />
          <path d="M8.5 14.5H12V17.25A2.75 2.75 0 1 1 8.5 14.5Z" fill="#0ACF83" />
        </svg>
      );
    case 'x':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.244 3H21.3L14.62 10.63L22.48 21H16.33L11.51 14.7L6 21H2.94L10.08 12.83L2.54 3H8.85L13.21 8.76L18.244 3ZM17.17 19.17H18.86L7.92 4.73H6.11L17.17 19.17Z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="ig-flow" x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F59E0B" />
              <stop offset="50%" stopColor="#EC4899" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="18" height="18" rx="5.5" stroke="url(#ig-flow)" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="4.1" stroke="url(#ig-flow)" strokeWidth="1.9" />
          <circle cx="17.3" cy="6.7" r="1.15" fill="url(#ig-flow)" />
        </svg>
      );
    case 'thinking':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3.5C7.8 3.5 5 6.4 5 10.2C5 12.6 6.2 14.4 7.7 15.5V18.2C7.7 19.1 8.4 19.8 9.3 19.8H14.7C15.6 19.8 16.3 19.1 16.3 18.2V15.5C17.8 14.4 19 12.6 19 10.2C19 6.4 16.2 3.5 12 3.5Z"
            stroke="#A78BFA"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle cx="9.6" cy="10.4" r="1.35" fill="#A78BFA" />
          <circle cx="14.4" cy="10.4" r="1.35" fill="#A78BFA" />
          <path d="M10.2 15.8H13.8" stroke="#A78BFA" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'doomscrolling':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="6" y="2.5" width="12" height="19" rx="3" stroke="#F59E0B" strokeWidth="1.7" />
          <path d="M9.5 9.5L12 7L14.5 9.5M12 7V15.5" stroke="#F59E0B" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="18.2" r="0.9" fill="#F59E0B" />
        </svg>
      );
    case 'orchestration':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="6" cy="12" r="2.6" stroke="#60A5FA" strokeWidth="1.75" />
          <circle cx="18" cy="6.5" r="2.3" stroke="#60A5FA" strokeWidth="1.75" />
          <circle cx="18" cy="17.5" r="2.3" stroke="#60A5FA" strokeWidth="1.75" />
          <path d="M8.5 10.8L15.7 7.6M8.5 13.2L15.7 16.4" stroke="#60A5FA" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
  }
}

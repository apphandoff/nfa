'use client';

import type {
  FlowCardVisualKind,
  FlowSubStepStatus,
  FlowToolId,
  OutputFormatId,
  TaskTypeId,
} from '@/lib/flow/types';

/**
 * Uniform, crisp tool icons backed by the user's normalized 128x128 PNG assets
 * in `/public/assets/flow-tools/`, plus status rings for multi-step cards.
 */

const TOOL_IMAGE_SRC: Partial<Record<FlowToolId, string>> = {
  'claude-cowork': '/assets/flow-tools/claude-cowork.png',
  'claude-code': '/assets/flow-tools/claude-code.png',
  aistudio: '/assets/flow-tools/ai-studio.png',
  antigravity: '/assets/flow-tools/antigravity.png',
  gemini: '/assets/flow-tools/gemini.png',
  codex: '/assets/flow-tools/codex.png',
  grok: '/assets/flow-tools/grok-bot.png',
};

export function ToolLogo({
  tool,
  size = 34,
  muted = false,
}: {
  tool: FlowToolId;
  size?: number;
  muted?: boolean;
}) {
  const opacityClass = muted ? 'opacity-65 saturate-75' : 'opacity-100';
  const imgSrc = TOOL_IMAGE_SRC[tool];

  if (imgSrc) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={imgSrc}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        draggable={false}
        style={{ width: size, height: size }}
        className={`shrink-0 object-contain select-none transition-opacity duration-200 ${opacityClass}`}
      />
    );
  }

  if (tool === 'hand') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 transition-opacity duration-200 ${opacityClass}`}
      >
        <path
          d="M11.4 13.5V6.6C11.4 5.7 12.1 5 13 5C13.9 5 14.6 5.7 14.6 6.6V12.5M14.6 12.5V5.8C14.6 4.9 15.3 4.2 16.2 4.2C17.1 4.2 17.8 4.9 17.8 5.8V12.8M17.8 12.8V7.8C17.8 6.9 18.5 6.2 19.4 6.2C20.3 6.2 21 6.9 21 7.8V16.6C21 20.5 18 23.4 14.2 23.4C11.1 23.4 8.8 21.7 7.6 18.8L5.7 14.2C5.3 13.3 5.7 12.2 6.6 11.8C7.5 11.4 8.5 11.8 9 12.7L10.4 15.1V8.6C10.4 7.7 11.1 7 12 7"
          stroke="#4B5563"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (tool === 'claude-chat') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 transition-opacity duration-200 ${opacityClass}`}
      >
        <rect x="2.5" y="2.5" width="23" height="23" rx="6.5" fill="#D97757" />
        <path
          d="M8.8 10.6C8.8 9.2 9.9 8.2 11.4 8.2H16.6C18.1 8.2 19.2 9.2 19.2 10.6V14.8C19.2 16.2 18.1 17.2 16.6 17.2H13.4L9.8 19.8V17.2C9.2 16.9 8.8 16 8.8 14.8V10.6Z"
          fill="#FFFFFF"
        />
        <circle cx="12.2" cy="12.7" r="1" fill="#D97757" />
        <circle cx="15.8" cy="12.7" r="1" fill="#D97757" />
      </svg>
    );
  }

  if (tool === 'output') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 transition-opacity duration-200 ${opacityClass}`}
      >
        <rect
          x="3.5"
          y="4.5"
          width="21"
          height="19"
          rx="5"
          fill="#F1F5F9"
          stroke="#475569"
          strokeWidth="1.65"
        />
        <path
          d="M8.5 14.2H11.5L12.7 16.2H15.3L16.5 14.2H19.5"
          stroke="#475569"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M14 8.2V12.8M11.9 10.7L14 12.8L16.1 10.7"
          stroke="#475569"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // brain (kept clean and optically matched to the 34px asset icons)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 transition-opacity duration-200 ${opacityClass}`}
    >
      <path
        d="M14 6.4C14 4.8 12.6 3.8 11 4.1C9.5 4.4 8.5 5.6 8.5 7.1C6.8 7.3 5.5 8.8 5.5 10.6C5.5 11.8 6.1 12.9 7 13.6C6.2 14.4 5.8 15.5 5.8 16.7C5.8 18.9 7.5 20.7 9.7 20.8C10.2 22.2 11.6 23.2 13.1 23.2C13.6 23.2 14 22.8 14 22.3V6.4Z"
        stroke="#6366F1"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14 6.4C14 4.8 15.4 3.8 17 4.1C18.5 4.4 19.5 5.6 19.5 7.1C21.2 7.3 22.5 8.8 22.5 10.6C22.5 11.8 21.9 12.9 21 13.6C21.8 14.4 22.2 15.5 22.2 16.7C22.2 18.9 20.5 20.7 18.3 20.8C17.8 22.2 16.4 23.2 14.9 23.2C14.4 23.2 14 22.8 14 22.3V6.4Z"
        stroke="#6366F1"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.6 11.3C10.7 11.3 11.6 12.1 11.6 13.2M18.4 11.3C17.3 11.3 16.4 12.1 16.4 13.2M10.4 16.8C11.2 16.3 12 16.3 12.7 16.8M17.6 16.8C16.8 16.3 16 16.3 15.3 16.8"
        stroke="#818CF8"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Output format icons (`mp4`, `mp3`, `image`, `any-text`, `zip`)
 * Rendered immediately to the right of the output name.
 */
export function OutputFormatIcon({
  format,
  size = 18,
  muted = false,
}: {
  format: OutputFormatId;
  size?: number;
  muted?: boolean;
}) {
  const opacityClass = muted ? 'opacity-60 saturate-75' : 'opacity-100';

  switch (format) {
    case 'mp4':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <rect
            x="2.2"
            y="3.8"
            width="15.6"
            height="12.4"
            rx="3.2"
            fill="#F0F4FF"
            stroke="#4F73D9"
            strokeWidth="1.4"
          />
          <path d="M8.4 7.3L13.1 10L8.4 12.7V7.3Z" fill="#4F73D9" />
        </svg>
      );

    case 'mp3':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <rect
            x="2.5"
            y="2.5"
            width="15"
            height="15"
            rx="4"
            fill="#F5F3FF"
            stroke="#7C5CD6"
            strokeWidth="1.4"
          />
          <path
            d="M8.5 13V7.3L13.4 6.2V11.8"
            stroke="#7C5CD6"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="7.3" cy="13.2" r="1.4" fill="#7C5CD6" />
          <circle cx="12.2" cy="12" r="1.4" fill="#7C5CD6" />
        </svg>
      );

    case 'image':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <rect
            x="2.5"
            y="3.2"
            width="15"
            height="13.6"
            rx="3.2"
            fill="#ECFDF5"
            stroke="#2B946B"
            strokeWidth="1.4"
          />
          <circle cx="7.2" cy="7.6" r="1.4" fill="#2B946B" />
          <path
            d="M4.2 14.5L8.2 10.6L10.8 13L13.1 10.9L16 14.5"
            stroke="#2B946B"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'any-text':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <path
            d="M5.2 2.8H11.8L15.4 6.4V15.4C15.4 16.5 14.5 17.4 13.4 17.4H5.2C4.1 17.4 3.2 16.5 3.2 15.4V4.8C3.2 3.7 4.1 2.8 5.2 2.8Z"
            fill="#F4F4F6"
            stroke="#63636B"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path
            d="M11.6 2.9V6.5H15.3"
            stroke="#63636B"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <line x1="6.2" y1="10" x2="12.4" y2="10" stroke="#63636B" strokeWidth="1.35" strokeLinecap="round" />
          <line x1="6.2" y1="13" x2="10.4" y2="13" stroke="#63636B" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
      );

    case 'zip':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <rect
            x="3"
            y="2.8"
            width="14"
            height="14.4"
            rx="3.2"
            fill="#FEF6EC"
            stroke="#C9822B"
            strokeWidth="1.4"
          />
          <path
            d="M10 3.2V5.4M10 7.4V9.2M8.8 5.4H11.2M8.8 9.2H11.2"
            stroke="#C9822B"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <rect
            x="8.3"
            y="10.8"
            width="3.4"
            height="3.6"
            rx="1"
            fill="#C9822B"
          />
        </svg>
      );
  }
}

/**
 * Small task-type icons placed at the bottom-right of a card.
 * Multiple icons can sit side by side cleanly.
 */
export function TaskTypeIcon({
  type,
  size = 18,
  muted = false,
}: {
  type: TaskTypeId;
  size?: number;
  muted?: boolean;
}) {
  const opacityClass = muted ? 'opacity-55 saturate-75' : 'opacity-90';

  switch (type) {
    case 'markdown':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <rect
            x="2"
            y="3.8"
            width="16"
            height="12.4"
            rx="2.6"
            stroke="#52525B"
            strokeWidth="1.45"
          />
          <path
            d="M5.1 12.8V7.2L7.7 10.1L10.3 7.2V12.8"
            stroke="#3F3F46"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M13.8 7.5V12.6M12.2 11L13.8 12.7L15.4 11"
            stroke="#3F3F46"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'python':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <path
            d="M9.9 2.6C7.1 2.6 7.2 3.8 7.2 3.8V5.6H10.1V6.2H5.6C5.6 6.2 3.4 6 3.4 9.2C3.4 12.4 5.3 12.2 5.3 12.2H6.5V10.6C6.5 10.6 6.4 8.7 8.4 8.7H11.5C11.5 8.7 13.2 8.7 13.2 7V4.3C13.2 4.3 13.5 2.6 9.9 2.6Z"
            fill="#3776AB"
          />
          <circle cx="8.6" cy="4.3" r="0.7" fill="#FFFFFF" />
          <path
            d="M10.1 17.4C12.9 17.4 12.8 16.2 12.8 16.2V14.4H9.9V13.8H14.4C14.4 13.8 16.6 14 16.6 10.8C16.6 7.6 14.7 7.8 14.7 7.8H13.5V9.4C13.5 9.4 13.6 11.3 11.6 11.3H8.5C8.5 11.3 6.8 11.3 6.8 13V15.7C6.8 15.7 6.5 17.4 10.1 17.4Z"
            fill="#E0A82E"
          />
          <circle cx="11.4" cy="15.7" r="0.7" fill="#FFFFFF" />
        </svg>
      );

    case 'skill-creation':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <path
            d="M10 2.4L12.1 7.9L17.6 10L12.1 12.1L10 17.6L7.9 12.1L2.4 10L7.9 7.9L10 2.4Z"
            fill="#EAE8FA"
            stroke="#6D5BD0"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <rect x="2.5" y="4.2" width="15" height="11.6" rx="2.6" stroke="#4F73D9" strokeWidth="1.45" />
          <path d="M8.5 7.4L12.8 10L8.5 12.6V7.4Z" fill="#4F73D9" />
        </svg>
      );

    case 'website':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <circle cx="10" cy="10" r="7.2" stroke="#52525B" strokeWidth="1.4" />
          <ellipse cx="10" cy="10" rx="3.2" ry="7.2" stroke="#52525B" strokeWidth="1.3" />
          <line x1="3.1" y1="10" x2="16.9" y2="10" stroke="#52525B" strokeWidth="1.3" />
        </svg>
      );

    case 'research':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 ${opacityClass}`}
        >
          <circle cx="8.8" cy="8.8" r="5.1" stroke="#52525B" strokeWidth="1.5" />
          <path d="M12.7 12.7L16.8 16.8" stroke="#52525B" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
  }
}

/**
 * Crisp checklist status ring matching the user's reference:
 * - done: solid soft-emerald circle with white checkmark
 * - active: dashed amber/orange ring
 * - pending: dashed cool-grey ring
 */
export function StepStatusRing({
  status,
  size = 18,
  muted = false,
}: {
  status: FlowSubStepStatus;
  size?: number;
  muted?: boolean;
}) {
  const opacityClass = muted ? 'opacity-65' : 'opacity-100';

  if (status === 'done') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 transition-transform duration-150 ${opacityClass}`}
      >
        <circle cx="10" cy="10" r="8.5" fill="#46B978" />
        <path
          d="M6.4 10.3L8.8 12.7L13.8 7.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (status === 'active') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 transition-transform duration-150 ${opacityClass}`}
      >
        <circle
          cx="10"
          cy="10"
          r="7.7"
          stroke="#EE9B1E"
          strokeWidth="1.85"
          strokeDasharray="3.3 2.7"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 transition-transform duration-150 ${opacityClass}`}
    >
      <circle
        cx="10"
        cy="10"
        r="7.7"
        stroke="#A4A6B0"
        strokeWidth="1.75"
        strokeDasharray="3.3 2.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

const SEGMENT_ANGLES = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Top-right card corner status indicator matching the user's reference visuals:
 * - `in-progress`: 12-segment dashed warm orange ring in a soft amber halo
 * - `draft`: 12-segment dashed cool grey ring in a soft neutral halo
 * - `ready`: solid hollow neutral grey ring in a soft neutral halo
 * - `progress`: solid grey ring with live green fractional arc
 * - `in-review`: royal-blue ring with 3/4 filled blue pie sector in a soft blue halo
 * - `completed`: solid emerald-green circle with bold white checkmark in a soft green halo
 */
export function CardStatusGlyph({
  kind,
  progress = 0,
  size = 20,
  withHalo = true,
}: {
  kind: FlowCardVisualKind;
  progress?: number;
  size?: number;
  withHalo?: boolean;
}) {
  const haloClass = !withHalo
    ? ''
    : kind === 'completed' || kind === 'progress'
      ? 'bg-[#EAF7EE]'
      : kind === 'in-progress'
        ? 'bg-[#FFF2E8]'
        : kind === 'in-review'
          ? 'bg-[#EDF3FF]'
          : 'bg-[#F2F3F6]';

  const outerSize = withHalo ? size + 8 : size;

  const renderGlyph = () => {
    if (kind === 'completed') {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <circle cx="12" cy="12" r="10" fill="#53AE64" />
          <path
            d="M8.1 12.3L10.8 15L16.2 9.4"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    if (kind === 'in-review') {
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
            r="9.2"
            stroke="#2B63E6"
            strokeWidth="1.9"
          />
          {/* 3/4 pie sector clockwise from 12 o'clock to 9 o'clock */}
          <path
            d="M12 12V5.4A6.6 6.6 0 1 1 5.4 12H12Z"
            fill="#2B63E6"
          />
        </svg>
      );
    }

    if (kind === 'progress') {
      const r = 8.8;
      const circumference = 2 * Math.PI * r;
      const clamped = Math.max(0.06, Math.min(1, progress));
      const dashOffset = circumference * (1 - clamped);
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
            r={r}
            stroke="#B4B7BF"
            strokeWidth="2.6"
          />
          <circle
            cx="12"
            cy="12"
            r={r}
            stroke="#53AE64"
            strokeWidth="2.7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 12 12)"
            className="transition-[stroke-dashoffset] duration-300 ease-out"
          />
        </svg>
      );
    }

    if (kind === 'ready') {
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
            r="8.8"
            stroke="#AEB1B9"
            strokeWidth="2.5"
          />
        </svg>
      );
    }

    // `in-progress` (warm orange 12-segment dashed ring) or `draft` (cool grey 12-segment dashed ring)
    const color = kind === 'in-progress' ? '#F26C31' : '#A9ACB4';
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {SEGMENT_ANGLES.map((deg) => (
          <rect
            key={deg}
            x="10.75"
            y="2.3"
            width="2.5"
            height="3.3"
            rx="0.7"
            fill={color}
            transform={`rotate(${deg} 12 12)`}
          />
        ))}
      </svg>
    );
  };

  return (
    <span
      style={{ width: outerSize, height: outerSize }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${haloClass}`}
    >
      {renderGlyph()}
    </span>
  );
}



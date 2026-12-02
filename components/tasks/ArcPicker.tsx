'use client';

import {
  type AnimationPlaybackControls,
  animate,
  type MotionValue,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export type ArcPickerOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type ArcPickerSide = 'top' | 'bottom' | 'left' | 'right';

export type ArcPickerProps = Omit<
  ComponentProps<'div'>,
  'children' | 'defaultValue' | 'onChange'
> & {
  options: readonly ArcPickerOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  side?: ArcPickerSide;
  radius?: number;
  itemHeight?: number;
  visibleCount?: number;
  disabled?: boolean;
  name?: string;
};

const SPRING_LAYOUT = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 36,
  mass: 0.9,
};

const SPRING_GLIDE = {
  type: 'spring' as const,
  stiffness: 260,
  damping: 30,
  mass: 0.95,
};

const COAST_SECONDS = 0.18;
const WHEEL_SETTLE_MS = 120;
const BRACKET_SPACE = 20;
const BRACKET_GAP = 4;
const BRACKET_EXPANSION = 6;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function capturePointer(element: Element, pointerId: number) {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Ignore when pointer capture is unavailable (synthetic events)
  }
}

function joinClasses(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

function ArcOption({
  option,
  index,
  position,
  verticalAnchor,
  radius,
  itemHeight,
  visibleCount,
  side,
  selected,
  disabled,
  setRef,
  onSelect,
}: {
  option: ArcPickerOption;
  index: number;
  position: MotionValue<number>;
  verticalAnchor: number | string;
  radius: number;
  itemHeight: number;
  visibleCount: number;
  side: ArcPickerSide;
  selected: boolean;
  disabled: boolean;
  setRef: (element: HTMLButtonElement | null) => void;
  onSelect: () => void;
}) {
  const horizontal = side === 'top' || side === 'bottom';
  const transform = useTransform(position, (at) => {
    const angle = clamp(((index - at) * itemHeight) / radius, -1.5, 1.5);
    const bend = radius * (1 - Math.cos(angle));
    const along = radius * Math.sin(angle);
    const x = horizontal ? along : side === 'left' ? bend : -bend;
    const y = horizontal ? (side === 'top' ? bend : -bend) : along;
    const rotation =
      ((side === 'left' || side === 'bottom' ? -angle : angle) * 180) / Math.PI;
    const anchor = horizontal ? '-50%' : side === 'left' ? '-100%' : '0%';
    return `translate3d(${x}px, ${y}px, 0) translate(${anchor}, -50%) rotate(${rotation}deg)`;
  });
  const opacity = useTransform(position, (at) => {
    const distance = Math.abs(index - at);
    return (
      clamp((visibleCount / 2 + 0.85 - distance) / 1.4, 0, 1) *
      (disabled || option.disabled ? 0.35 : 1)
    );
  });
  const pointerEvents = useTransform(position, (at) =>
    Math.abs(index - at) < visibleCount / 2 ? 'auto' : 'none'
  );

  return (
    <motion.button
      ref={setRef}
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled || option.disabled}
      tabIndex={selected && !disabled && !option.disabled ? 0 : -1}
      data-slot="arc-picker-option"
      data-value={option.value}
      data-selected={selected || undefined}
      onClick={(event) => {
        if (!event.defaultPrevented) onSelect();
      }}
      className={joinClasses(
        'font-display absolute cursor-pointer rounded-full px-3 py-1 text-[24px] leading-none font-medium tracking-[-0.01em] whitespace-nowrap outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35',
        horizontal && 'text-center',
        !horizontal && (side === 'left' ? 'text-right' : 'text-left'),
        selected
          ? 'text-[var(--text-1)]'
          : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
      )}
      style={{
        top: horizontal ? (side === 'top' ? 30 : 'calc(100% - 30px)') : '50%',
        left: horizontal ? '50%' : verticalAnchor,
        transformOrigin: horizontal
          ? 'center'
          : side === 'left'
            ? 'right center'
            : 'left center',
        maxWidth: horizontal ? 'calc(100% - 3.5rem)' : 'calc(100% - 2.5rem)',
        transform,
        opacity,
        pointerEvents,
      }}
    >
      <span
        data-slot="arc-picker-label"
        className="block overflow-hidden text-ellipsis"
      >
        {option.label}
      </span>
    </motion.button>
  );
}

function ArcSelectionFrame({
  width,
  expansion,
  side,
  verticalAnchor,
  visible,
}: {
  width: MotionValue<number>;
  expansion: MotionValue<number>;
  side: ArcPickerSide;
  verticalAnchor: number | string;
  visible: boolean;
}) {
  const horizontal = side === 'top' || side === 'bottom';
  const leading = useTransform<number, string>(
    [width, expansion],
    ([size = 0, amount = 0]) => {
      const extent = horizontal ? size / 2 : side === 'left' ? size : 0;
      const gap = BRACKET_GAP + clamp(amount, 0, 1) * BRACKET_EXPANSION;
      return `translate3d(${-extent - gap}px, -50%, 0) scaleY(${1 - clamp(amount, 0, 1) * 0.08})`;
    }
  );
  const trailing = useTransform<number, string>(
    [width, expansion],
    ([size = 0, amount = 0]) => {
      const extent = horizontal ? size / 2 : side === 'right' ? size : 0;
      const gap = BRACKET_GAP + clamp(amount, 0, 1) * BRACKET_EXPANSION;
      return `translate3d(${extent + gap}px, -50%, 0) scaleY(${1 - clamp(amount, 0, 1) * 0.08})`;
    }
  );
  const opacity = useTransform(width, (size) => (size > 0 ? 0.72 : 0));

  return (
    <div
      aria-hidden="true"
      data-slot="arc-picker-selection-frame"
      className="font-mono pointer-events-none absolute h-0 w-0 text-[18px] font-light text-[var(--accent)]"
      style={{
        top: horizontal ? (side === 'top' ? 30 : 'calc(100% - 30px)') : '50%',
        left: horizontal ? '50%' : verticalAnchor,
        visibility: visible ? undefined : 'hidden',
      }}
    >
      <motion.span
        data-slot="arc-picker-bracket"
        data-edge="leading"
        className="absolute right-0"
        style={{ transform: leading, opacity }}
      >
        [
      </motion.span>
      <motion.span
        data-slot="arc-picker-bracket"
        data-edge="trailing"
        className="absolute left-0"
        style={{ transform: trailing, opacity }}
      >
        ]
      </motion.span>
    </div>
  );
}

/** Radial arc single-choice picker with drag momentum, wheel detents, and native radio buttons. */
export function ArcPicker({
  options,
  value,
  defaultValue,
  onValueChange,
  side = 'right',
  radius = 220,
  itemHeight = 46,
  visibleCount = 3,
  disabled = false,
  name,
  className,
  style,
  onKeyDown,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture,
  onFocusCapture,
  onBlurCapture,
  onClickCapture,
  'aria-label': ariaLabel = 'Choose workspace mode',
  'aria-describedby': describedBy,
  ...props
}: ArcPickerProps) {
  const reducedMotion = useReducedMotion();
  const horizontal = side === 'top' || side === 'bottom';
  const instructionsId = useId();
  const root = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const first = options.find((option) => !option.disabled)?.value;
  const [internalValue, setInternalValue] = useState(defaultValue ?? first);
  const controlled = value !== undefined;
  const candidate = controlled ? value : internalValue;
  const selectedValue = options.some(
    (option) => option.value === candidate && !option.disabled
  )
    ? candidate
    : first;

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === selectedValue)
  );
  const safeRadius = Math.max(120, Number.isFinite(radius) ? radius : 220);
  const rowHeight = Math.max(32, Number.isFinite(itemHeight) ? itemHeight : 46);
  const count = Math.max(
    3,
    Number.isFinite(visibleCount) ? Math.floor(visibleCount) : 3
  );
  const [measurements, setMeasurements] = useState({ width: 0, labelWidth: 0 });
  const labelsKey = JSON.stringify(options.map((option) => option.label));
  const spacing = horizontal
    ? Math.max(rowHeight, measurements.labelWidth + BRACKET_SPACE * 2)
    : rowHeight;
  const verticalInset = Math.max(
    BRACKET_SPACE,
    Math.min(
      measurements.width * 0.34,
      measurements.width - measurements.labelWidth - BRACKET_SPACE
    )
  );
  const verticalAnchor = measurements.width
    ? side === 'left'
      ? measurements.width - verticalInset
      : verticalInset
    : side === 'left'
      ? '66%'
      : '34%';
  const curveRadius = horizontal
    ? Math.max(safeRadius, spacing * 2)
    : safeRadius;
  const shownCount = horizontal
    ? Math.min(
        count,
        Math.max(1, (measurements.width || count * spacing) / spacing)
      )
    : count;
  const horizontalHeight = Math.ceil(
    Math.max(
      rowHeight * 1.4,
      curveRadius *
        (1 -
          Math.cos(
            Math.min(1.35, (shownCount * spacing) / (2 * curveRadius))
          )) +
        rowHeight +
        12
    )
  );

  const position = useMotionValue(selectedIndex);
  const activity = useMotionValue(0);
  const expansion = useSpring(activity, SPRING_GLIDE);
  const frameTarget = useMotionValue(0);
  const frameWidth = useSpring(frameTarget, SPRING_LAYOUT);
  const frameMeasured = useRef(false);
  const animation = useRef<AnimationPlaybackControls | null>(null);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelTarget = useRef<number | null>(null);
  const reconcileFrame = useRef(0);
  const request = useRef(selectedValue);
  const tracking = useRef(false);
  const instant = useRef(false);
  const drag = useRef<{
    id: number;
    coordinate: number;
    position: number;
    lastCoordinate: number;
    time: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const focusWithin = useRef(false);
  const optionsKey = JSON.stringify(
    options.map((option) => [option.value, !!option.disabled])
  );
  const configuration = JSON.stringify([
    optionsKey,
    side,
    spacing,
    disabled,
    !!reducedMotion,
  ]);
  const previousConfiguration = useRef(configuration);
  const latest = useRef({
    options,
    selectedIndex,
    selectedValue,
    controlled,
    disabled,
    reducedMotion,
    spacing,
    horizontal,
    onValueChange,
  });

  useLayoutEffect(() => {
    latest.current = {
      options,
      selectedIndex,
      selectedValue,
      controlled,
      disabled,
      reducedMotion,
      spacing,
      horizontal,
      onValueChange,
    };
  });

  const measureFrame = useCallback(() => {
    const current = latest.current;
    const width =
      buttons.current.get(current.selectedValue ?? '')?.offsetWidth ?? 0;
    frameTarget.set(width);
    if (!frameMeasured.current || instant.current || current.reducedMotion) {
      frameWidth.jump(width);
    }
    frameMeasured.current = true;
  }, [frameTarget, frameWidth]);

  useLayoutEffect(() => {
    void optionsKey;
    void labelsKey;
    const element = root.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      const labelWidth = Math.max(
        0,
        ...Array.from(buttons.current.values(), (button) => button.offsetWidth)
      );
      setMeasurements((previous) =>
        previous.width === width && previous.labelWidth === labelWidth
          ? previous
          : { width, labelWidth }
      );
      measureFrame();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const button of buttons.current.values()) observer.observe(button);
    measure();
    return () => observer.disconnect();
  }, [optionsKey, labelsKey, measureFrame]);

  useLayoutEffect(() => {
    void selectedValue;
    void reducedMotion;
    measureFrame();
  }, [selectedValue, reducedMotion, measureFrame]);

  const stop = useCallback(() => {
    animation.current?.stop();
    animation.current = null;
    if (wheelTimer.current) clearTimeout(wheelTimer.current);
    wheelTimer.current = null;
    wheelTarget.current = null;
    cancelAnimationFrame(reconcileFrame.current);
    tracking.current = false;
    activity.set(0);
    if (latest.current.reducedMotion) expansion.jump(0);
    const pointer = drag.current;
    drag.current = null;
    if (pointer && root.current?.hasPointerCapture(pointer.id)) {
      root.current.releasePointerCapture(pointer.id);
    }
  }, [activity, expansion]);

  const settle = useCallback(
    (index: number, immediate = false) => {
      animation.current?.stop();
      const complete = () => {
        tracking.current = false;
        animation.current = null;
        wheelTarget.current = null;
        activity.set(0);
      };
      if (immediate || latest.current.reducedMotion) {
        position.jump(index);
        complete();
      } else {
        animation.current = animate(position, index, {
          ...SPRING_LAYOUT,
          onComplete: complete,
        });
      }
    },
    [activity, position]
  );

  useLayoutEffect(() => {
    const changed = previousConfiguration.current !== configuration;
    previousConfiguration.current = configuration;
    if (changed || !tracking.current || selectedValue !== request.current) {
      stop();
      request.current = selectedValue;
      settle(selectedIndex, instant.current || disabled || !!reducedMotion);
    }
    if (changed) {
      suppressClick.current = false;
    }
    instant.current = false;
    if (focusWithin.current && selectedValue !== undefined && !disabled) {
      buttons.current.get(selectedValue)?.focus({ preventScroll: true });
    }
  }, [
    selectedValue,
    selectedIndex,
    configuration,
    disabled,
    reducedMotion,
    settle,
    stop,
  ]);

  const publish = useCallback(
    (index: number, keyboard = false) => {
      const current = latest.current;
      const option = current.options[index];
      if (!option || option.disabled || current.disabled) return;
      if (option.value === request.current) return;
      request.current = option.value;
      if (!current.controlled) setInternalValue(option.value);
      current.onValueChange?.(option.value);
      if (!current.controlled) return;
      cancelAnimationFrame(reconcileFrame.current);
      reconcileFrame.current = requestAnimationFrame(() => {
        reconcileFrame.current = requestAnimationFrame(() => {
          if (
            request.current !== option.value ||
            latest.current.selectedValue === option.value
          ) {
            return;
          }
          stop();
          request.current = latest.current.selectedValue;
          settle(latest.current.selectedIndex, keyboard);
          if (
            (keyboard || focusWithin.current) &&
            latest.current.selectedValue !== undefined
          ) {
            buttons.current
              .get(latest.current.selectedValue)
              ?.focus({ preventScroll: true });
          }
        });
      });
    },
    [settle, stop]
  );

  const select = useCallback(
    (index: number, keyboard = false) => {
      const current = latest.current;
      const option = current.options[index];
      if (!option || option.disabled || current.disabled) return;
      stop();
      instant.current = keyboard;
      if (keyboard) {
        expansion.jump(0);
        frameWidth.jump(frameTarget.get());
      }
      publish(index, keyboard);
      settle(index, keyboard);
      if (keyboard) {
        buttons.current.get(option.value)?.focus({ preventScroll: true });
      }
    },
    [expansion, frameTarget, frameWidth, publish, settle, stop]
  );

  const nearestEnabled = useCallback((at: number) => {
    let nearest = -1;
    let distance = Infinity;
    latest.current.options.forEach((option, index) => {
      if (!option.disabled && Math.abs(index - at) < distance) {
        nearest = index;
        distance = Math.abs(index - at);
      }
    });
    return nearest;
  }, []);

  useEffect(
    () =>
      position.on('change', (at) => {
        if (!tracking.current || latest.current.disabled) return;
        const next = nearestEnabled(at);
        if (next < 0) return;
        const previous = latest.current.options.findIndex(
          (option) => option.value === request.current
        );
        const step = next > previous ? 1 : -1;
        if (previous < 0 || previous === next) publish(next);
        else {
          for (
            let index = previous + step;
            step > 0 ? index <= next : index >= next;
            index += step
          ) {
            publish(index);
          }
        }
      }),
    [nearestEnabled, position, publish]
  );

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      const current = latest.current;
      if (
        current.disabled ||
        event.ctrlKey ||
        drag.current?.moved ||
        !current.options.some((option) => !option.disabled)
      ) {
        return;
      }
      const useX = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (!current.horizontal && useX) return;
      const delta =
        (current.horizontal && useX ? event.deltaX : event.deltaY) *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? current.horizontal
              ? element.clientWidth
              : element.clientHeight
            : 1);
      if (!delta) return;
      const enabled = current.options
        .map((option, index) => ({ option, index }))
        .filter(({ option }) => !option.disabled);
      const firstIdx = enabled[0]?.index ?? 0;
      const lastIdx = enabled[enabled.length - 1]?.index ?? firstIdx;
      const from = wheelTarget.current ?? position.get();
      if ((from <= firstIdx && delta < 0) || (from >= lastIdx && delta > 0)) {
        return;
      }
      event.preventDefault();
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      if (current.reducedMotion) {
        const at = enabled.findIndex(
          ({ option }) => option.value === request.current
        );
        const next =
          enabled[clamp(at + Math.sign(delta), 0, enabled.length - 1)];
        if (next) select(next.index, true);
      } else {
        if (wheelTarget.current === null) {
          animation.current?.stop();
          animation.current = null;
        }
        instant.current = false;
        tracking.current = true;
        activity.set(1);
        const next = clamp(from + delta / current.spacing, firstIdx, lastIdx);
        wheelTarget.current = next;
        position.set(next);
        wheelTimer.current = setTimeout(() => {
          wheelTimer.current = null;
          wheelTarget.current = null;
          settle(nearestEnabled(next));
        }, WHEEL_SETTLE_MS);
      }
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', wheel);
      stop();
    };
  }, [activity, nearestEnabled, position, select, settle, stop]);

  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    const enabled = options
      .map((option, index) => ({ option, index }))
      .filter(({ option }) => !option.disabled);
    if (!enabled.length) return;
    const at = Math.max(
      0,
      enabled.findIndex(({ option }) => option.value === request.current)
    );
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        next = at + 1;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        next = at - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = enabled.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const option = enabled[clamp(next, 0, enabled.length - 1)];
    if (option) select(option.index, true);
  };

  const release = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    if (root.current?.hasPointerCapture(event.pointerId)) {
      root.current.releasePointerCapture(event.pointerId);
    }
    if (!current.moved) return;
    suppressClick.current = true;
    if (cancelled) {
      tracking.current = false;
      activity.set(0);
      settle(latest.current.selectedIndex);
    } else {
      const velocity =
        performance.now() - current.time > 100 ? 0 : current.velocity;
      settle(
        nearestEnabled(
          position.get() + (reducedMotion ? 0 : velocity * COAST_SECONDS)
        )
      );
    }
  };

  return (
    <div
      {...props}
      ref={root}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-describedby={[describedBy, instructionsId].filter(Boolean).join(' ')}
      aria-disabled={disabled || undefined}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      data-slot="arc-picker"
      data-side={side}
      className={joinClasses(
        'relative w-full min-w-0 cursor-grab select-none overflow-hidden active:cursor-grabbing',
        disabled && 'cursor-default opacity-50',
        className
      )}
      style={{
        touchAction: horizontal ? 'pan-y pinch-zoom' : 'pan-x pinch-zoom',
        height: horizontal ? horizontalHeight : count * rowHeight,
        maskImage: `linear-gradient(to ${horizontal ? 'right' : 'bottom'}, transparent, black 14%, black 86%, transparent)`,
        WebkitMaskImage: `linear-gradient(to ${horizontal ? 'right' : 'bottom'}, transparent, black 14%, black 86%, transparent)`,
        ...style,
      }}
      onKeyDown={keyboard}
      onFocusCapture={(event) => {
        focusWithin.current = true;
        onFocusCapture?.(event);
      }}
      onBlurCapture={(event) => {
        if (
          event.relatedTarget &&
          !root.current?.contains(event.relatedTarget)
        ) {
          focusWithin.current = false;
        }
        onBlurCapture?.(event);
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (
          event.defaultPrevented ||
          disabled ||
          selectedValue === undefined ||
          event.button !== 0 ||
          !event.isPrimary
        ) {
          return;
        }
        stop();
        suppressClick.current = false;
        const coordinate = horizontal ? event.clientX : event.clientY;
        drag.current = {
          id: event.pointerId,
          coordinate,
          position: position.get(),
          lastCoordinate: coordinate,
          time: performance.now(),
          velocity: 0,
          moved: false,
        };
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        const current = drag.current;
        if (
          event.defaultPrevented ||
          !current ||
          current.id !== event.pointerId
        ) {
          return;
        }
        const coordinate = horizontal ? event.clientX : event.clientY;
        const delta = coordinate - current.coordinate;
        if (!current.moved && Math.abs(delta) < 6) return;
        current.moved = true;
        tracking.current = true;
        instant.current = false;
        activity.set(reducedMotion ? 0 : 1);
        if (root.current && !root.current.hasPointerCapture(event.pointerId)) {
          capturePointer(root.current, event.pointerId);
        }
        const now = performance.now();
        const elapsed = Math.max(8, now - current.time);
        current.velocity =
          current.velocity * 0.35 +
          ((current.lastCoordinate - coordinate) / spacing / elapsed) *
            1000 *
            0.65;
        current.lastCoordinate = coordinate;
        current.time = now;
        const next = clamp(
          current.position - delta / spacing,
          0,
          Math.max(0, options.length - 1)
        );
        position.set(reducedMotion ? Math.round(next) : next);
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        release(event, false);
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        release(event, true);
      }}
      onLostPointerCapture={(event) => {
        onLostPointerCapture?.(event);
        release(event, true);
      }}
      onClickCapture={(event) => {
        onClickCapture?.(event);
        if (suppressClick.current && event.detail > 0) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick.current = false;
        }
      }}
    >
      <span id={instructionsId} className="sr-only">
        {horizontal
          ? 'Drag horizontally or scroll to choose. Use arrow keys to switch.'
          : 'Drag vertically or scroll to choose. Use arrow keys to switch.'}
      </span>
      {name && (
        <input
          type="hidden"
          name={name}
          value={selectedValue ?? ''}
          disabled={disabled}
        />
      )}
      {options.map((option, index) => (
        <ArcOption
          key={option.value}
          option={option}
          index={index}
          position={position}
          verticalAnchor={verticalAnchor}
          radius={curveRadius}
          itemHeight={spacing}
          visibleCount={shownCount}
          side={side}
          selected={option.value === selectedValue}
          disabled={disabled}
          setRef={(element) => {
            if (element) buttons.current.set(option.value, element);
            else buttons.current.delete(option.value);
          }}
          onSelect={() => select(index)}
        />
      ))}
      <ArcSelectionFrame
        width={frameWidth}
        expansion={expansion}
        side={side}
        verticalAnchor={verticalAnchor}
        visible={selectedValue !== undefined}
      />
    </div>
  );
}

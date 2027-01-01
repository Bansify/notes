import React from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { Moon, Sun } from 'lucide-react';

// =============================================================================
// Google Material 3 Expressive motion tokens for Bansify Notes.
//
// Curves follow the M3 motion specification (Emphasized, Emphasized Decelerate,
// Emphasized Accelerate) paired with tactile spring physics for continuous,
// interruptible transitions. Every animation automatically collapses when the
// user enables `prefers-reduced-motion` via `<MotionConfig reducedMotion="user">`.
// =============================================================================

export const M3_EMPHASIZED = [0.2, 0, 0, 1] as const;
export const M3_EMPHASIZED_DECEL = [0.05, 0.7, 0.1, 1] as const;
export const M3_EMPHASIZED_ACCEL = [0.3, 0, 0.8, 0.15] as const;

/** Default expressive spatial spring (active nav pill, cards, switches). */
export const SPRING_EXPRESSIVE: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 34,
  mass: 0.85,
};

/** Smooth gentle spring (drawers, bottom sheets, sidebar width, card reflow). */
export const SPRING_GENTLE: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 32,
  mass: 0.9,
};

/** Snappy crisp spring (popovers, dropdown menus, toggle thumbs, press bounce). */
export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 580,
  damping: 34,
  mass: 0.7,
};

/** Playful micro-spring (pin twist, checkbox check pop, FAB entrance). */
export const SPRING_BOUNCY: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 22,
  mass: 0.65,
};

/** Shared page / container transition (Feed <-> Editor <-> Settings). */
export const SCREEN_TRANSITION: Transition = {
  duration: 0.28,
  ease: M3_EMPHASIZED_DECEL,
};

/** Fast fade/pop for overlays and backdrops. */
export const BACKDROP_TRANSITION: Transition = {
  duration: 0.2,
  ease: M3_EMPHASIZED,
};

/** Stagger delay capped so long lists still feel snappy like Google Keep. */
export function staggerDelay(index: number, step = 0.028, maxItems = 10): number {
  return Math.min(index, maxItems) * step;
}

/** Smoothly rotating Sun <-> Moon icon used across Sidebar, Settings, and AccountSheet. */
export const AnimatedThemeIcon: React.FC<{
  isDark: boolean;
  className?: string;
  sunClassName?: string;
  moonClassName?: string;
  strokeWidth?: number;
}> = ({
  isDark,
  className = 'w-4 h-4',
  sunClassName = '',
  moonClassName = '',
  strokeWidth = 1.9,
}) => (
  <AnimatePresence mode="wait" initial={false}>
    {isDark ? (
      <motion.span
        key="sun"
        initial={{ rotate: -80, scale: 0.5, opacity: 0 }}
        animate={{ rotate: 0, scale: 1, opacity: 1 }}
        exit={{ rotate: 80, scale: 0.5, opacity: 0 }}
        transition={{ duration: 0.22, ease: M3_EMPHASIZED }}
        className="inline-flex items-center justify-center"
      >
        <Sun className={`${className} ${sunClassName}`} strokeWidth={strokeWidth} />
      </motion.span>
    ) : (
      <motion.span
        key="moon"
        initial={{ rotate: 80, scale: 0.5, opacity: 0 }}
        animate={{ rotate: 0, scale: 1, opacity: 1 }}
        exit={{ rotate: -80, scale: 0.5, opacity: 0 }}
        transition={{ duration: 0.22, ease: M3_EMPHASIZED }}
        className="inline-flex items-center justify-center"
      >
        <Moon className={`${className} ${moonClassName}`} strokeWidth={strokeWidth} />
      </motion.span>
    )}
  </AnimatePresence>
);

/** Crisp Material 3 animated checkmark stroke (draws cleanly when checked). */
export const AnimatedCheckmark: React.FC<{
  checked: boolean;
  className?: string;
}> = ({ checked, className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <motion.path
      d="M3.25 8.25L6.5 11.5L12.75 4.75"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      initial={false}
      animate={{
        pathLength: checked ? 1 : 0,
        opacity: checked ? 1 : 0,
      }}
      transition={{
        pathLength: { duration: 0.22, ease: M3_EMPHASIZED_DECEL },
        opacity: { duration: 0.1 },
      }}
    />
  </svg>
);

/** Triggers a lightweight Material 3 ripple wave at the pointer coordinates. */
export function spawnRipple(event: React.PointerEvent<HTMLElement>): void {
  if (typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 1.9;
  const x = event.clientX - rect.left - size / 2;
  const y = event.clientY - rect.top - size / 2;

  const wave = document.createElement('span');
  wave.className = 'm3-ripple-wave';
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${x}px`;
  wave.style.top = `${y}px`;
  el.appendChild(wave);
  wave.addEventListener('animationend', () => wave.remove(), { once: true });
  window.setTimeout(() => wave.remove(), 550);
}

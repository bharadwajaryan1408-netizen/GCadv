import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useTheme } from '../lib/theme';

interface GoConnectLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  animated?: boolean;
  tone?: 'light' | 'dark' | 'auto';
  variant?: 'default' | 'transparent';
  reloadOnClick?: boolean;
}

export function GoConnectLogo({
  size = 'md',
  showWordmark = true,
  animated = false,
  tone = 'auto',
  variant = 'default',
  reloadOnClick = false,
}: GoConnectLogoProps) {
  const prefersReducedMotion = useReducedMotion();
  const { resolvedTheme } = useTheme();
  const shouldAnimate = animated && !prefersReducedMotion;
  const effectiveTone = tone === 'auto' ? (resolvedTheme === 'dark' ? 'dark' : 'light') : tone;
  const isTransparent = variant === 'transparent';

  const iconDims =
    size === 'lg' ? 'w-10 h-10' : size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-[19px]';

  const primaryStroke = isTransparent
    ? effectiveTone === 'dark'
      ? '#FFFFFF'
      : '#1D4ED8'
    : '#FFFFFF';
  const accentStroke = isTransparent
    ? effectiveTone === 'dark'
      ? '#4ADE80'
      : '#15803D'
    : '#4ADE80';

  const content = (
    <>
      <motion.svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        whileHover={
          reloadOnClick && !prefersReducedMotion
            ? { rotate: -8, scale: 1.06 }
            : undefined
        }
        transition={{ type: 'spring', stiffness: 420, damping: 20 }}
        className={`${iconDims} shrink-0`}
        aria-hidden="true"
      >
        {!isTransparent && (
          <rect
            width="40"
            height="40"
            rx="10"
            fill={effectiveTone === 'dark' ? 'var(--blue-fill)' : '#1D4ED8'}
          />
        )}
        <motion.path
          d="M12 20C12 15.5817 15.5817 12 20 12H25.5C26.8807 12 28 13.1193 28 14.5C28 15.8807 26.8807 17 25.5 17H20C18.3431 17 17 18.3431 17 20C17 21.6569 18.3431 23 20 23H22.5"
          stroke={primaryStroke}
          strokeWidth={isTransparent ? '3.1' : '2.8'}
          strokeLinecap="round"
          initial={shouldAnimate ? { pathLength: 0.15, opacity: 0.6 } : false}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        />
        <motion.path
          d="M28 20C28 24.4183 24.4183 28 20 28H14.5C13.1193 28 12 26.8807 12 25.5C12 24.1193 13.1193 23 14.5 23H20C21.6569 23 23 21.6569 23 20"
          stroke={accentStroke}
          strokeWidth={isTransparent ? '3.1' : '2.8'}
          strokeLinecap="round"
          initial={shouldAnimate ? { pathLength: 0.15, opacity: 0.6 } : false}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.7, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
        />
        <motion.circle
          cx="28"
          cy="20"
          r="2.2"
          fill={primaryStroke}
          initial={shouldAnimate ? { scale: 0, opacity: 0 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.35, delay: 0.35 }}
        />
      </motion.svg>

      {showWordmark && (
        <span
          className={`font-display ${textSize} font-extrabold tracking-tight ${
            effectiveTone === 'dark' ? 'text-[#FFFFFF]' : 'text-[var(--text)]'
          }`}
        >
          Go
          <span
            className={
              effectiveTone === 'dark' ? 'text-[#4ADE80]' : 'text-[var(--green-text)]'
            }
          >
            Connect
          </span>
        </span>
      )}
    </>
  );

  if (reloadOnClick) {
    return (
      <motion.button
        type="button"
        onClick={() => window.location.reload()}
        title="Reload GoConnect"
        aria-label="Reload GoConnect"
        whileHover={prefersReducedMotion ? undefined : { scale: 1.04 }}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
        transition={{ type: 'spring', stiffness: 450, damping: 24 }}
        className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none cursor-pointer rounded-xl px-1.5 py-1 -mx-1.5 -my-1 hover:bg-[var(--blue-tint)] active:bg-[var(--surface-2)] transition-colors"
      >
        {content}
      </motion.button>
    );
  }

  return (
    <motion.span
      whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
      transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
      className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none"
    >
      {content}
    </motion.span>
  );
}

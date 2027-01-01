import React from 'react';

const SCALLOP_PATH =
  'M50,4 C57,4 60,11 67,13 C74,15 80,10 85,17 C90,24 86,31 89,38 C92,45 97,47 96,54 C95,61 88,63 85,70 C82,77 86,83 80,88 C74,93 67,89 60,92 C53,95 51,98 44,96 C37,94 36,88 29,86 C22,84 16,88 11,82 C6,76 10,69 7,62 C4,55 2,52 4,45 C6,38 12,37 14,30 C16,23 11,17 18,12 C25,7 32,11 39,8 C46,5 43,4 50,4 Z';

interface ScallopedBadgeProps {
  className?: string;
}

export const ScallopedBadge: React.FC<ScallopedBadgeProps> = ({
  className = 'w-10 h-10 text-card-purple',
}) => (
  <svg aria-hidden="true" viewBox="0 0 100 100" className={`pointer-events-none ${className}`}>
    <path fill="currentColor" d={SCALLOP_PATH} />
  </svg>
);

export const ScallopedWatermark: React.FC<{ className?: string }> = ({
  className = '-top-8 -right-10 w-52 h-52',
}) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 100 100"
    className={`pointer-events-none absolute text-light-on-surface dark:text-dark-on-surface opacity-[0.045] scallop-drift ${className}`}
  >
    <path fill="currentColor" d={SCALLOP_PATH} />
  </svg>
);

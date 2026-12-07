import React from 'react';

interface ScallopedBadgeProps {
  className?: string;
  variant?: '12-lobe' | 'watermark';
}

export const ScallopedBadge: React.FC<ScallopedBadgeProps> = ({
  className = 'w-11 h-11 text-card-purple',
  variant = '12-lobe',
}) => {
  const pathData =
    variant === 'watermark'
      ? 'M50,2 C57,2 60,9 67,11 C74,13 80,8 85,15 C90,22 86,29 89,36 C92,43 99,45 98,53 C97,61 90,63 87,70 C84,77 88,84 82,89 C76,94 69,90 62,93 C55,96 53,100 45,98 C37,96 36,89 29,87 C22,85 16,89 11,83 C6,77 10,70 7,63 C4,56 0,53 2,45 C4,37 11,36 13,29 C15,22 10,16 17,11 C24,6 31,10 38,7 C45,4 43,2 50,2 Z'
      : 'M50,4 C57,4 60,11 67,13 C74,15 80,10 85,17 C90,24 86,31 89,38 C92,45 97,47 96,54 C95,61 88,63 85,70 C82,77 86,83 80,88 C74,93 67,89 60,92 C53,95 51,98 44,96 C37,94 36,88 29,86 C22,84 16,88 11,82 C6,76 10,69 7,62 C4,55 2,52 4,45 C6,38 12,37 14,30 C16,23 11,17 18,12 C25,7 32,11 39,8 C46,5 43,4 50,4 Z';

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      className={`pointer-events-none ${className}`}
    >
      <path fill="currentColor" d={pathData} />
    </svg>
  );
};

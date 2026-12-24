import React from 'react';

interface LodgeCoreMarkProps {
  className?: string;
}

/**
 * Clean geometric vector rendering of the LodgeCore roof-and-key emblem
 * (matching /lodgecore-logo.png) using currentColor so it renders crisply
 * on dark editorial photography and light authentication surfaces alike.
 */
export function LodgeCoreMark({ className = 'h-7 w-7' }: LodgeCoreMarkProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Outer angled roofline & L-wing */}
      <path
        d="M5 19.5L20 6L35 19.5L32.8 22.1L29 18.7V27.6L21.6 34H17.3L25.5 26.8V16.6L20 11.7L11.5 19.3V29.5H20.8L17.9 34H8.2V22.4L5 19.5Z"
        fill="currentColor"
      />
      {/* Key emblem suspended inside the gable */}
      <path
        d="M20 15.2C18.18 15.2 16.7 16.68 16.7 18.5C16.7 19.86 17.52 21.02 18.7 21.52V27.5H21.3V25.7H22.7V23.9H21.3V22.6H22.3V21.52C23.48 21.02 24.3 19.86 24.3 18.5C24.3 16.68 22.82 15.2 20 15.2ZM20 19.8C19.28 19.8 18.7 19.22 18.7 18.5C18.7 17.78 19.28 17.2 20 17.2C20.72 17.2 21.3 17.78 21.3 18.5C21.3 19.22 20.72 19.8 20 19.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

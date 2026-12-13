// The walkthrough's cartoon glove: white, dark outline, index finger pointing
// up, the other fingers curled and the thumb tucked across the palm.
import React from 'react';

const INK = '#1b3544';

export const HandIcon: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className, style }) => (
  <svg viewBox="0 0 100 118" fill="none" aria-hidden className={className} style={style}>
    <g stroke={INK} strokeWidth="4" strokeLinejoin="round">
      <rect x="25" y="97" width="54" height="17" rx="5" fill="#155780" />
      <path d="M20 72 Q20 62 30 62 H74 Q86 62 86 74 V82 Q86 100 66 100 H40 Q20 100 20 84 Z" fill="#ffffff" />
      <rect x="25" y="4" width="17" height="80" rx="8.5" fill="#ffffff" />
      <rect x="41" y="44" width="16" height="40" rx="8" fill="#ffffff" />
      <rect x="56" y="47" width="16" height="37" rx="8" fill="#ffffff" />
      <rect x="70" y="52" width="16" height="32" rx="8" fill="#ffffff" />
    </g>
    {/* The palm in front of the finger bottoms, and its outline again. */}
    <path d="M22 70 H84 V82 Q84 98 66 98 H40 Q22 98 22 84 Z" fill="#ffffff" />
    <path d="M86 70 V82 Q86 100 66 100 H40 Q20 100 20 84 V70" stroke={INK} strokeWidth="4" />
    <rect x="12" y="72" width="36" height="16" rx="8" transform="rotate(-12 30 80)" fill="#ffffff" stroke={INK} strokeWidth="4" />
    <path d="M30 14 V44" stroke={INK} strokeWidth="3" strokeLinecap="round" opacity=".15" />
  </svg>
);

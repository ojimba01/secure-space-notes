// The walkthrough's pointer: the classic pixel arrow, black outline and white
// fill, raised off the page by a dark offset copy. Its tip is the top-left
// corner, so the walkthrough places that corner on the control.
import React from 'react';

/** B outline, W fill, space nothing. One row per line, tip at the top left. */
const ARROW = [
  'B',
  'BB',
  'BWB',
  'BWWB',
  'BWWWB',
  'BWWWWB',
  'BWWWWWB',
  'BWWWWWWB',
  'BWWWWWWWB',
  'BWWWWWWWWB',
  'BWWWWWWWWWB',
  'BWWWWWWBBBBB',
  'BWWWBWWB',
  'BWWBBWWB',
  'BWB  BWWB',
  'BB   BWWB',
  'B     BWWB',
  '      BWWB',
  '       BB',
];

const cells = (kind: string) =>
  ARROW.flatMap((row, y) =>
    Array.from(row).flatMap((c, x) => (c === kind ? [`M${x} ${y}h1v1h-1z`] : [])),
  ).join('');

const OUTLINE = cells('B');
const FILL = cells('W');
const SHAPE = OUTLINE + FILL;

export const HandIcon: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className, style }) => (
  <svg viewBox="0 0 14 21" aria-hidden className={className} style={style} shapeRendering="crispEdges">
    <path d={SHAPE} transform="translate(1.2 1.2)" fill="#3a3a3a" />
    <path d={FILL} fill="#ffffff" />
    <path d={OUTLINE} fill="#111111" />
  </svg>
);

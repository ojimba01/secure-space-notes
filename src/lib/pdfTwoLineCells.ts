// The table rows of the Housing Stabilization Plan.
//
// Each goal's actions sit in rows about two lines tall (Actions, Person
// responsible, Target date, Progress update, Date completed). Sized to fit,
// a long answer came out in three or four lines of tiny type, and a short one
// in large type beside it. The printed copy instead draws every row at one
// readable size in at most two lines, and the web form warns while an answer
// is too long for that.
//
// A goal's person responsible is usually the same for all of its actions;
// printed on every row it reads as the name repeated, so a name already shown
// for the goal is printed once.

/** The type size every row is printed at. */
export const ROW_FONT_SIZE = 8;
/** The smallest size an over-long answer is shrunk to, to keep it to two lines. */
export const ROW_MIN_FONT_SIZE = 6;
export const ROW_MAX_LINES = 2;

/** The row boxes, by the start of their PDF field name, and their width in points. */
const ROW_WIDTHS: Record<string, number> = {
  ActionsRow: 221,
  'Person ResponsibleRow': 67,
  'Target Date to CompleteRow': 67,
  'Progress updateRow': 143,
  'Date CompletedRow': 61,
};

/** Room lost to the box's border and padding, kept a little generous. */
const INSET = 8;

const ROW_FIELD = /^(ActionsRow|Person ResponsibleRow|Target Date to CompleteRow|Progress updateRow|Date CompletedRow)(\d+)(_\d+)?$/;

/** The usable width of a row box, or null when the field is not a row box. */
export function rowWidth(field: string): number | null {
  const m = ROW_FIELD.exec(field);
  return m ? ROW_WIDTHS[m[1]] - INSET : null;
}

/** Lines the text wraps to at a width, measured by `measure` (text → width). */
export function wrapLines(text: string, width: number, measure: (s: string) => number): number {
  let lines = 0;
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let line = '';
    lines += 1;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines += 1;
      // A word wider than the box breaks across lines.
      line = '';
      for (const ch of word) {
        if (line && measure(line + ch) > width) {
          lines += 1;
          line = ch;
        } else line += ch;
      }
    }
  }
  return lines;
}

/**
 * The size to print a row's answer at: the row size, or smaller just as far
 * as keeps it to two lines.
 */
export function rowFontSize(text: string, width: number, widthAt: (s: string, size: number) => number): number {
  for (let size = ROW_FONT_SIZE; size > ROW_MIN_FONT_SIZE; size -= 0.25) {
    if (wrapLines(text, width, (s) => widthAt(s, size)) <= ROW_MAX_LINES) return size;
  }
  return ROW_MIN_FONT_SIZE;
}

/**
 * Person responsible boxes that repeat a name already printed for the same
 * goal. Each goal has three action rows (1–3, 4–6, …) in each section.
 */
export function repeatedResponsible(values: Map<string, string>): Set<string> {
  const repeated = new Set<string>();
  const seen = new Map<string, Set<string>>();
  const fields = [...values.keys()]
    .map((f) => ({ f, m: /^Person ResponsibleRow(\d+)(_\d+)?$/.exec(f) }))
    .filter((x): x is { f: string; m: RegExpExecArray } => !!x.m)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]));
  for (const { f, m } of fields) {
    const goal = `${Math.ceil(Number(m[1]) / 3)}${m[2] ?? ''}`;
    const name = (values.get(f) ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!name) continue;
    const names = seen.get(goal) ?? new Set<string>();
    if (names.has(name)) repeated.add(f);
    names.add(name);
    seen.set(goal, names);
  }
  return repeated;
}

/** Lines an answer takes in the web form's measure (Arial matches Helvetica's widths). */
let canvas: CanvasRenderingContext2D | null = null;
export function printedLines(field: string, text: string): number {
  const width = rowWidth(field);
  if (width === null || !text.trim() || typeof document === 'undefined') return 0;
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return 0;
  canvas.font = `${ROW_FONT_SIZE}px Helvetica, Arial, sans-serif`;
  return wrapLines(text, width, (s) => canvas!.measureText(s).width);
}

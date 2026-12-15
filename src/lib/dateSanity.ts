// Dates a person typed that cannot be real.
//
// A date box accepts a two-digit year as the year itself, so "12/22/26" can
// be saved as 12/22/0026. That once turned one authorization into five claims
// dated in the year 27 and overwrote the client's 30-day billing period.
//
// Two rules:
//   - On entry, refuse a year before 2000 or more than 3 years ahead. A date
//     of birth has its own rule: not after today and not before 1900.
//   - On display, a stored date before 2000 or more than 2 years after the
//     latest sensible deadline is a date to correct, not work to do.
import { todayAgency } from '@/lib/billing';
import { UserFacingError } from '@/lib/errorMessages';

export const EARLIEST_YEAR = 2000;
/** Furthest an entered date may be from today. */
export const ENTRY_YEARS_AHEAD = 3;
/** Furthest a stored billing date may be from today before it is flagged. */
export const STORED_YEARS_AHEAD = 2;
/** Earliest year a date of birth may have. */
export const EARLIEST_BIRTH_YEAR = 1900;

const yearOf = (iso: string) => Number(iso.slice(0, 4));

/** Whether a stored date is impossible. Empty dates are not. */
export function isImpossibleDate(iso: string | null | undefined, today = todayAgency()): boolean {
  if (!iso) return false;
  const y = yearOf(iso);
  if (!Number.isFinite(y)) return true;
  return y < EARLIEST_YEAR || y > yearOf(today) + STORED_YEARS_AHEAD;
}

/** The labels staff see for each authorization date column. */
export const DATE_FIELD_LABEL: Record<string, string> = {
  auth_30_start: '30-day start',
  auth_30_end: '30-day end',
  auth_150_start: '150-day start',
  auth_150_end: '150-day end',
  auth_180_start: '180-day start',
  auth_180_end: '180-day end',
  start_date: 'Start date',
  end_date: 'End date',
  cycle_start: 'Billing period start',
  cycle_end: 'Billing period end',
  final_deadline: 'Last day to bill',
  intake_date: 'Intake date',
  submitted_date: 'Date submitted',
  date_of_birth: 'Date of birth',
};

const usDate = (iso: string) => {
  const [y, m, d] = iso.split('T')[0].split('-');
  return `${m}/${d}/${y}`;
};

export interface DateProblem {
  /** The column the date was typed for. */
  field: string;
  /** What to show, naming the box as the screen labels it. */
  message: string;
}

/**
 * Every impossible date in a set of fields about to be saved, in the order
 * given. Only date-like values are checked. `labels` names each box as the
 * screen shows it; a field without one falls back to DATE_FIELD_LABEL.
 */
export function enteredDateProblems(
  values: Record<string, unknown>,
  today = todayAgency(),
  labels: Record<string, string> = {},
): DateProblem[] {
  const problems: DateProblem[] = [];
  for (const [field, value] of Object.entries(values)) {
    if (typeof value !== 'string' || !/^\d{1,6}-\d{2}-\d{2}/.test(value)) continue;
    const y = yearOf(value);
    const label = labels[field] ?? DATE_FIELD_LABEL[field];
    const box = label ? `The ${label} box` : 'A date box';
    const shown = usDate(value);
    const monthDay = shown.slice(0, 5);
    const say = (message: string) => problems.push({ field, message });
    if (field === 'date_of_birth') {
      if (y < EARLIEST_BIRTH_YEAR) {
        say(`${box} shows ${shown}, which is too far in the past. Type all four digits of the year, such as ${monthDay}/1985.`);
      } else if (value.slice(0, 10) > today.slice(0, 10)) {
        say(`${box} shows ${shown}, which is after today. Check the date of birth and correct it.`);
      }
      continue;
    }
    if (y < EARLIEST_YEAR) {
      say(`${box} shows ${shown}, which is too far in the past. Type all four digits of the year, such as ${monthDay}/${yearOf(today)}.`);
    } else if (y > yearOf(today) + ENTRY_YEARS_AHEAD) {
      say(`${box} shows ${shown}, which is more than ${ENTRY_YEARS_AHEAD} years from today. Check the year and correct it.`);
    }
  }
  return problems;
}

/** The message for the first impossible date, or null when every date is fine. */
export function enteredDateProblem(
  values: Record<string, unknown>,
  today = todayAgency(),
  labels: Record<string, string> = {},
): string | null {
  return enteredDateProblems(values, today, labels)[0]?.message ?? null;
}

/** Throws the first problem as a message for people, so a save stops before it writes. */
export function assertEnteredDates(
  values: Record<string, unknown>,
  today = todayAgency(),
  labels: Record<string, string> = {},
): void {
  const problem = enteredDateProblems(values, today, labels)[0];
  if (problem) throw new UserFacingError(problem.message, problem.field);
}

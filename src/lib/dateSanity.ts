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
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${m}/${d}/${y}`;
};

/**
 * The message for the first impossible date in a set of fields about to be
 * saved, or null when every date is fine. Only date-like values are checked.
 */
export function enteredDateProblem(values: Record<string, unknown>, today = todayAgency()): string | null {
  for (const [field, value] of Object.entries(values)) {
    if (typeof value !== 'string' || !/^\d{1,6}-\d{2}-\d{2}/.test(value)) continue;
    const y = yearOf(value);
    const label = DATE_FIELD_LABEL[field] ?? 'A date';
    if (field === 'date_of_birth') {
      if (y < EARLIEST_BIRTH_YEAR) {
        return `${label} has the year ${String(y).padStart(4, '0')} (${usDate(value)}). Enter the full year, such as 1985.`;
      }
      if (value.slice(0, 10) > today.slice(0, 10)) {
        return `${label} is after today (${usDate(value)}). Check the date.`;
      }
      continue;
    }
    if (y < EARLIEST_YEAR) {
      return `${label} has the year ${String(y).padStart(4, '0')} (${usDate(value)}). Enter the full year, such as ${yearOf(today)}.`;
    }
    if (y > yearOf(today) + ENTRY_YEARS_AHEAD) {
      return `${label} has the year ${y} (${usDate(value)}). Check the year.`;
    }
  }
  return null;
}

/** Throws the message from enteredDateProblem, so a save stops before it writes. */
export function assertEnteredDates(values: Record<string, unknown>, today = todayAgency()): void {
  const problem = enteredDateProblem(values, today);
  if (problem) throw new Error(problem);
}

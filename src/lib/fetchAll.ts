// Every row of a query, a page at a time.
//
// The database returns at most 1,000 rows to one request, and says nothing
// when it stops there. A count or a list built from one request is short
// without warning once a table grows past that, so anything that presents a
// total reads through this instead.
export const PAGE_ROWS = 1000;

interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

/**
 * Calls `page(from, to)` for consecutive ranges until a page comes back short.
 * The query must have a stable order (an `order` on a unique column, or one
 * that ends in `id`), or rows can move between pages.
 */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_ROWS) return rows;
  }
}

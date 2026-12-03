import { fetchProductivity, type ProductivityRow } from "./productivity";
import { isRealSeller } from "./scoring";
import type { MonthResult } from "./annual-retrospective";

// Reads only existing aggregates; bounded concurrency avoids a year of requests hitting the database at once.
export async function fetchAnnualMonths(year: number, today: string, teamId: string | null): Promise<MonthResult[]> {
  const currentYear = Number(today.slice(0, 4));
  const count = year === currentYear ? Number(today.slice(5, 7)) : 12;
  const months: MonthResult[] = [];
  for (let first = 1; first <= count; first += 2) {
    const batch = Array.from({ length: Math.min(2, count - first + 1) }, (_, i) => first + i);
    months.push(...await Promise.all(batch.map(async (month) => {
      const start = `${year}-${String(month).padStart(2, "0")}-01`;
      const end = year === currentYear && month === count ? today : `${year}-${String(month).padStart(2, "0")}-${new Date(year, month, 0).getDate()}`;
      const raw = await fetchProductivity({ start, end, teamId });
      const seen = new Set<string>();
      const rows: ProductivityRow[] = raw.filter((r) => {
        if (!isRealSeller(r.nome) || seen.has(r.vendedor_id)) return false;
        seen.add(r.vendedor_id);
        return true;
      });
      return { month, rows };
    })));
  }
  return months;
}
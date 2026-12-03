import { fetchProductivity, type ProductivityRow } from "./productivity";
import { isRealSeller } from "./scoring";
import { annualRows, type EstimatedContract, type MonthResult } from "./annual-retrospective";
import { getAnnualContractSellers } from "./annual-contracts.functions";

export type ContractRankings = { largest: EstimatedContract[]; totals: EstimatedContract[] };
export async function fetchEstimatedContracts(year: number, teamId: string | null, months: MonthResult[]): Promise<ContractRankings> {
  const sellers = new Map(annualRows(months).map((row) => [row.vendedor_id, row]));
  if (sellers.size === 0) return { largest: [], totals: [] };
  const results = await getAnnualContractSellers({ data: { year, teamId } });
  const withSellers = (entries: { sellerId: string; value: number }[]) => entries.flatMap(({ sellerId, value }) => {
    const seller = sellers.get(sellerId);
    return seller ? [{ id: sellerId, seller, value }] : [];
  });
  return { largest: withSellers(results.largest), totals: withSellers(results.totals) };
}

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
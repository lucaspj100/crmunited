import { fetchProductivity, type ProductivityRow } from "./productivity";
import { isRealSeller } from "./scoring";
import { annualRows, semesterRange, type EstimatedContract, type MonthResult, type Semester } from "./annual-retrospective";
import { getAnnualContractSellers } from "./annual-contracts.functions";

type Rankings = { largest: EstimatedContract[]; totals: EstimatedContract[] };
export type ContractRankings = { withManager: Rankings; withoutManager: Rankings };
export async function fetchEstimatedContracts(semester: Semester, teamId: string | null, months: MonthResult[]): Promise<ContractRankings> {
  const sellers = new Map(annualRows(months).map((row) => [row.vendedor_id, row]));
  const empty = { withManager: { largest: [], totals: [] }, withoutManager: { largest: [], totals: [] } };
  if (sellers.size === 0) return empty;
  const results = await getAnnualContractSellers({ data: { year: semester.year, half: semester.half, teamId } });
  const withSellers = (entries: { sellerId: string; value: number }[]) => entries.flatMap(({ sellerId, value }) => {
    const seller = sellers.get(sellerId);
    return seller ? [{ id: sellerId, seller, value }] : [];
  });
  return {
    withManager: { largest: withSellers(results.largest), totals: withSellers(results.totals) },
    withoutManager: { largest: withSellers(results.largestWithoutManager), totals: withSellers(results.totalsWithoutManager) },
  };
}

// Reads only existing aggregates; bounded concurrency avoids a semester of requests hitting the database at once.
export async function fetchSemesterMonths(semester: Semester, today: string, teamId: string | null): Promise<MonthResult[]> {
  const range = semesterRange(semester, today);
  if (!range) return [];
  const { year } = semester;
  const result: MonthResult[] = [];
  for (let i = 0; i < range.months.length; i += 2) {
    const batch = range.months.slice(i, i + 2);
    result.push(...await Promise.all(batch.map(async (month) => {
      const start = `${year}-${String(month).padStart(2, "0")}-01`;
      const monthEnd = `${year}-${String(month).padStart(2, "0")}-${new Date(year, month, 0).getDate()}`;
      const end = monthEnd > range.end ? range.end : monthEnd;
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
  return result;
}

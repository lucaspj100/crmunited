import { fetchProductivity, type ProductivityRow } from "./productivity";
import { isRealSeller } from "./scoring";
import { annualRows, estimatedContractValue, type MonthResult } from "./annual-retrospective";
import { supabase } from "@/integrations/supabase/client";

export type EstimatedContract = { id: string; seller: ProductivityRow; value: number };
export async function fetchEstimatedContracts(year: number, today: string, months: MonthResult[]): Promise<EstimatedContract[]> {
  const sellers = new Map(annualRows(months).map((row) => [row.vendedor_id, row]));
  if (sellers.size === 0) return [];
  const results: EstimatedContract[] = [];
  const end = year === Number(today.slice(0, 4)) ? today : `${year}-12-31`;
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("leads")
      .select("id,owner_id,enrollment_value,monthly_fee,material_value")
      .eq("status", "matricula").gte("enrollment_date", `${year}-01-01`).lte("enrollment_date", end)
      .in("owner_id", Array.from(sellers.keys())).order("id").range(offset, offset + 499);
    if (error) throw error;
    for (const lead of data ?? []) {
      const seller = sellers.get(lead.owner_id);
      const value = estimatedContractValue(lead);
      if (seller && value !== null && value > 0) results.push({ id: lead.id, seller, value });
    }
    if ((data?.length ?? 0) < 500) break;
  }
  return results.sort((a, b) => b.value - a.value || a.id.localeCompare(b.id)).slice(0, 3);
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
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { annualRows, estimatedContractValue, rankContractSellers, RETROSPECTIVE_MANAGER_IDS, semesterRange, type ContractAmounts } from "./annual-retrospective";
import type { ProductivityRow } from "./productivity";

// Lucas confirmed these corrections on 2026-12-03 for retrospective reads only.
// Accept the known typo or confirmed value; unexpected future edits need review.
export function curatedContractValue(lead: ContractAmounts & { id: string }): number | null {
  if (lead.id === "dae9225f-2038-4492-a53f-223257c73670") {
    if (lead.material_value !== 166800 && lead.material_value !== 1668) return null;
    return estimatedContractValue({ ...lead, material_value: 1668 });
  }
  if (lead.id === "8cc19d16-928e-46d3-8813-190d1c8a4233") {
    if (lead.monthly_fee !== 1248 && lead.monthly_fee !== 248) return null;
    return estimatedContractValue({ ...lead, monthly_fee: 248 });
  }
  return estimatedContractValue(lead);
}

// Team-facing aggregate only: student rows never leave the server.
export async function readAnnualContractSellers({ data, context }: {
  data: { year: number; half: 1 | 2; teamId: string | null };
  context: { supabase: SupabaseClient<Database>; userId: string };
}) {
    const { data: roles, error: roleError } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
    if (roleError || !roles?.some((r) => ["admin", "franqueado", "vendedor"].includes(r.role))) throw new Error("Acesso não autorizado.");
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const range = semesterRange({ year: data.year, half: data.half }, today);
    if (!range) throw new Error("Semestre inválido.");
    const { start, end } = range;
    // The existing team-facing aggregate authorizes which sellers are visible.
    const { data: rows, error: rowsError } = await context.supabase.rpc("productivity_summary" as never, {
      _start: start, _end: end, _vendedor_id: null, _team_id: data.teamId,
    } as never);
    if (rowsError) throw new Error("Não foi possível consultar a equipe.");
    const sellers = new Map(annualRows([{ month: 1, rows: (rows ?? []) as unknown as ProductivityRow[] }]).map((r) => [r.vendedor_id, r]));
    const empty = { largest: [], totals: [], largestWithoutManager: [], totalsWithoutManager: [] };
    if (!sellers.size) return empty;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const best = new Map<string, number>();
    const totalCents = new Map<string, number>();
    for (let offset = 0; ; offset += 500) {
      const { data: leads, error } = await supabaseAdmin.from("leads")
        .select("id,owner_id,enrollment_value,monthly_fee,material_value")
        .eq("status", "matricula").gte("enrollment_date", start).lte("enrollment_date", end)
        .in("owner_id", Array.from(sellers.keys())).order("id").range(offset, offset + 499);
      if (error) throw new Error("Não foi possível consultar os contratos.");
      for (const lead of leads ?? []) {
        const value = curatedContractValue(lead);
        if (value === null || value <= 0) continue;
        if (value > (best.get(lead.owner_id) ?? 0)) best.set(lead.owner_id, value);
        totalCents.set(lead.owner_id, (totalCents.get(lead.owner_id) ?? 0) + Math.round(value * 100));
      }
      if ((leads?.length ?? 0) < 500) break;
    }
    const rank = (values: Map<string, number>, exclude?: ReadonlySet<string>) => rankContractSellers(Array.from(values).flatMap(([id, value]) => {
      const seller = sellers.get(id);
      return seller ? [{ id, seller, value }] : [];
    }), exclude).map(({ seller, value }) => ({ sellerId: seller.vendedor_id, value }));
    const totals = new Map(Array.from(totalCents, ([id, cents]) => [id, cents / 100]));
    return {
      largest: rank(best),
      totals: rank(totals),
      largestWithoutManager: rank(best, RETROSPECTIVE_MANAGER_IDS),
      totalsWithoutManager: rank(totals, RETROSPECTIVE_MANAGER_IDS),
    };
}

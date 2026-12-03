import type { ProductivityRow } from "./productivity";

const excluded = ["ana c moreira", "pedro burin", "marcela sagrado", "marcela borges sagrado", "rodrigo polizel"];
export function retrospectiveEligible(name: string) {
  const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
  return !excluded.some((n) => normalized === n || normalized.startsWith(`${n} `));
}
export type MonthResult = { month: number; rows: ProductivityRow[] };
export const AVERAGE_CONTRACT_MONTHS = 18;
export type ContractAmounts = { enrollment_value: number | null; monthly_fee: number | null; material_value: number | null };
export function estimatedContractValue(amounts: ContractAmounts): number | null {
  const values = [amounts.enrollment_value, amounts.monthly_fee, amounts.material_value];
  if (values.some((value) => value === null || !Number.isFinite(value) || value < 0)) return null;
  if (amounts.enrollment_value === null || amounts.monthly_fee === null || amounts.material_value === null) return null;
  return Math.round((amounts.enrollment_value + amounts.monthly_fee * AVERAGE_CONTRACT_MONTHS + amounts.material_value) * 100) / 100;
}
export type AnnualAward = {
  key: string; title: string; value: number; unit: string; detail: string;
  winners: ProductivityRow[];
};
const metrics = ["ligacoes_feitas", "ligacoes_atendidas", "interessados_gerados", "entrevistas_marcadas", "entrevistas_realizadas", "matriculas", "linkedins_checkout", "whatsapps_checkout"] as const;
export function annualRows(months: MonthResult[]) {
  const sellers = new Map<string, ProductivityRow>();
  for (const month of months) for (const row of month.rows) {
    if (!retrospectiveEligible(row.nome)) continue;
    const current = sellers.get(row.vendedor_id);
    if (!current) sellers.set(row.vendedor_id, { ...row });
    else for (const key of metrics) current[key] = (current[key] ?? 0) + (row[key] ?? 0);
  }
  return Array.from(sellers.values());
}
export function annualAwards(months: MonthResult[], completedMonth: number): AnnualAward[] {
  const rows = annualRows(months);
  const award = (key: string, title: string, unit: string, detail: string, metric: (r: ProductivityRow) => number): AnnualAward => {
    const value = Math.max(0, ...rows.map(metric));
    return { key, title, unit, detail, value, winners: value > 0 ? rows.filter((r) => Math.abs(metric(r) - value) < 1e-8) : [] };
  };
  const result = [
    award("enrollments", "Campeão de matrículas", "matrículas", "Matrículas registradas no ano", (r) => r.matriculas),
    award("interested", "Gerador de oportunidades", "interessados", "Interessados gerados · não leads apenas recebidos", (r) => r.interessados_gerados),
    award("conversion", "Melhor conversão", "%", "Matrículas ÷ entrevistas realizadas · mínimo 20 entrevistas; razão dos registros do período", (r) => r.entrevistas_realizadas >= 20 && r.matriculas <= r.entrevistas_realizadas ? 100 * r.matriculas / r.entrevistas_realizadas : 0),
    award("calls", "Força da prospecção", "ligações", "Ligações registradas no Discador", (r) => r.ligacoes_feitas),
    award("linkedin", "Destaque LinkedIn", "mensagens", "Mensagens LinkedIn registradas no CRM", (r) => r.linkedins_checkout),
  ];
  const growth = new Map<string, { value: number; detail: string }>();
  for (const row of rows) {
    const history = months.filter((m) => m.month <= completedMonth).sort((a, b) => a.month - b.month);
    const firstActive = history.findIndex((m) => m.rows.some((r) => r.vendedor_id === row.vendedor_id && metrics.some((key) => (r[key] ?? 0) > 0)));
    const active = firstActive >= 0 ? history.slice(firstActive) : [];
    if (active.length < 6) continue;
    const total = (list: MonthResult[]) => list.reduce((sum, m) => sum + (m.rows.find((r) => r.vendedor_id === row.vendedor_id)?.matriculas ?? 0), 0);
    const baseline = total(active.slice(0, 3));
    const recent = total(active.slice(-3));
    if (baseline > 0 && recent > baseline) growth.set(row.vendedor_id, { value: 100 * (recent - baseline) / baseline, detail: `${baseline} → ${recent} matrículas · primeiros 3 versus últimos 3 meses completos com histórico` });
  }
  const evolution = award("growth", "Maior evolução", "%", "Primeiros 3 versus últimos 3 meses completos · mínimo 6 meses de histórico e base positiva", (r) => growth.get(r.vendedor_id)?.value ?? 0);
  if (evolution.winners.length === 1) evolution.detail = growth.get(evolution.winners[0]?.vendedor_id ?? "")?.detail ?? evolution.detail;
  result.splice(3, 0, evolution);
  const records = months.flatMap((m) => m.rows.filter((r) => retrospectiveEligible(r.nome)).map((row) => ({ month: m.month, row })));
  const best = Math.max(0, ...records.map((r) => r.row.matriculas));
  const record = records.filter((r) => r.row.matriculas === best && best > 0);
  result.push({ key: "record", title: "Recorde mensal", unit: "matrículas", value: best, detail: record.map((r) => `${r.row.nome.trim()}: mês ${String(r.month).padStart(2, "0")}`).join(" · ") || "Sem matrículas registradas", winners: rows.filter((r) => record.some((m) => m.row.vendedor_id === r.vendedor_id)) });
  return result;
}
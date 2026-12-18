import type { ProductivityRow } from "./productivity";

const excluded = ["ana c moreira", "pedro burin", "marcela sagrado", "marcela borges sagrado", "rodrigo polizel"];
export function retrospectiveEligible(name: string) {
  const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
  return !excluded.some((n) => normalized === n || normalized.startsWith(`${n} `));
}
export type MonthResult = { month: number; rows: ProductivityRow[] };
// Lucas's two accounts (seller and ADM): the manager can be hidden from rankings when presenting team results.
export const RETROSPECTIVE_MANAGER_IDS: ReadonlySet<string> = new Set(["aab32cad-308f-4092-8c27-a54690fa8708", "a4eec2fc-9fe8-47d3-b615-879dc08dac7d"]);
// Work in the CRM began in June 2026, so that month opens the first retrospective (2º semestre 2026).
export const WORK_START_MONTH = { year: 2026, month: 6 } as const;
export type Semester = { year: number; half: 1 | 2 };
export function currentSemester(today: string): Semester {
  return { year: Number(today.slice(0, 4)), half: Number(today.slice(5, 7)) <= 6 ? 1 : 2 };
}
export function semesterLabel(s: Semester) { return `${s.half}º semestre ${s.year}`; }
export function semesterKey(s: Semester) { return `${s.year}-${s.half}`; }
/** Months and date range of a semester, cut at today and at the CRM start; null when it has not begun or predates the CRM. */
export function semesterRange(s: Semester, today: string): { start: string; end: string; months: number[] } | null {
  const cur = currentSemester(today);
  if (s.year * 2 + s.half > cur.year * 2 + cur.half) return null;
  let first = s.half === 1 ? 1 : 7;
  const last = s.year === cur.year && s.half === cur.half ? Number(today.slice(5, 7)) : s.half === 1 ? 6 : 12;
  if (s.year < WORK_START_MONTH.year || (s.year === WORK_START_MONTH.year && s.half === 1)) return null;
  if (s.year === WORK_START_MONTH.year && s.half === 2) first = WORK_START_MONTH.month;
  const months = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const lastDay = new Date(s.year, last, 0).getDate();
  const end = s.year === cur.year && s.half === cur.half ? today : `${s.year}-${String(last).padStart(2, "0")}-${lastDay}`;
  return { start: `${s.year}-${String(first).padStart(2, "0")}-01`, end, months };
}
export function semesterOptions(today: string): Semester[] {
  const list: Semester[] = [];
  for (let s = currentSemester(today); semesterRange(s, today); s = s.half === 2 ? { year: s.year, half: 1 } : { year: s.year - 1, half: 2 }) list.push(s);
  return list;
}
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
  ranking: { row: ProductivityRow; value: number; position: number }[];
};
export type EstimatedContract = { id: string; seller: ProductivityRow; value: number };
export function rankContractSellers(contracts: EstimatedContract[], excludeIds: ReadonlySet<string> = new Set()): EstimatedContract[] {
  const best = new Map<string, EstimatedContract>();
  for (const contract of contracts) {
    if (!retrospectiveEligible(contract.seller.nome) || excludeIds.has(contract.seller.vendedor_id) || !Number.isFinite(contract.value) || contract.value <= 0) continue;
    const current = best.get(contract.seller.vendedor_id);
    if (!current || contract.value > current.value || (contract.value === current.value && contract.id.localeCompare(current.id) < 0)) {
      best.set(contract.seller.vendedor_id, contract);
    }
  }
  const sorted = Array.from(best.values()).sort((a, b) => b.value - a.value || a.seller.nome.localeCompare(b.seller.nome) || a.seller.vendedor_id.localeCompare(b.seller.vendedor_id));
  return sorted.filter((entry) => sorted.findIndex((other) => other.value === entry.value) < 3);
}
const metrics = ["ligacoes_feitas", "ligacoes_atendidas", "interessados_gerados", "entrevistas_marcadas", "entrevistas_realizadas", "matriculas", "linkedins_checkout", "whatsapps_checkout"] as const;
export function annualRows(months: MonthResult[], excludeIds: ReadonlySet<string> = new Set()) {
  const sellers = new Map<string, ProductivityRow>();
  for (const month of months) for (const row of month.rows) {
    if (!retrospectiveEligible(row.nome) || excludeIds.has(row.vendedor_id)) continue;
    const current = sellers.get(row.vendedor_id);
    if (!current) sellers.set(row.vendedor_id, { ...row });
    else for (const key of metrics) current[key] = (current[key] ?? 0) + (row[key] ?? 0);
  }
  return Array.from(sellers.values());
}
export function annualAwards(months: MonthResult[], completedMonth: number, excludeIds: ReadonlySet<string> = new Set()): AnnualAward[] {
  const rows = annualRows(months, excludeIds);
  const award = (key: string, title: string, unit: string, detail: string, metric: (r: ProductivityRow) => number): AnnualAward => {
    const value = Math.max(0, ...rows.map(metric));
    const sorted = rows.map((row) => ({ row, value: metric(row) })).filter((entry) => entry.value > 0).sort((a, b) => b.value - a.value || a.row.nome.localeCompare(b.row.nome));
    const ranking = sorted.map((entry) => ({ ...entry, position: sorted.findIndex((other) => Math.abs(other.value - entry.value) < 1e-8) + 1 })).filter((entry) => entry.position <= 3);
    return { key, title, unit, detail, value, winners: value > 0 ? rows.filter((r) => Math.abs(metric(r) - value) < 1e-8) : [], ranking };
  };
  const result = [
    award("enrollments", "Campeão de vendas", "vendas", "Vendas registradas no semestre", (r) => r.matriculas),
    award("interested", "Gerador de oportunidades", "interessados", "Interessados gerados · não leads apenas recebidos", (r) => r.interessados_gerados),
    award("conversion", "Melhor conversão", "%", "Vendas ÷ entrevistas realizadas · mínimo 20 entrevistas; razão dos registros do período", (r) => r.entrevistas_realizadas >= 20 && r.matriculas <= r.entrevistas_realizadas ? 100 * r.matriculas / r.entrevistas_realizadas : 0),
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
    if (baseline > 0 && recent > baseline) growth.set(row.vendedor_id, { value: 100 * (recent - baseline) / baseline, detail: `${baseline} → ${recent} vendas · primeiros 3 versus últimos 3 meses completos com histórico` });
  }
  const evolution = award("growth", "Maior evolução", "%", "Primeiros 3 versus últimos 3 meses completos · mínimo 6 meses de histórico e base positiva", (r) => growth.get(r.vendedor_id)?.value ?? 0);
  if (evolution.winners.length === 1) evolution.detail = growth.get(evolution.winners[0]?.vendedor_id ?? "")?.detail ?? evolution.detail;
  result.splice(3, 0, evolution);
  const records = months.flatMap((m) => m.rows.filter((r) => retrospectiveEligible(r.nome) && !excludeIds.has(r.vendedor_id)).map((row) => ({ month: m.month, row })));
  const best = Math.max(0, ...records.map((r) => r.row.matriculas));
  const record = records.filter((r) => r.row.matriculas === best && best > 0);
  result.push(award("record", "Recorde mensal", "vendas", record.map((r) => `${r.row.nome.trim()}: mês ${String(r.month).padStart(2, "0")}`).join(" · ") || "Sem vendas registradas", (row) => Math.max(0, ...records.filter((r) => r.row.vendedor_id === row.vendedor_id).map((r) => r.row.matriculas))));
  return result;
}
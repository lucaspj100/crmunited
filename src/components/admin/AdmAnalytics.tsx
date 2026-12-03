import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Target, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { fetchProductivity, previousPeriodRange, type Period, type ProductivityRow } from "@/lib/productivity";
import { isRealSeller } from "@/lib/scoring";
import { InterestedAuditCard } from "@/components/processos/InterestedAuditCard";

export const TEAM_GOALS = { ligacoes: 500, entrevistas: 20, matriculas: 5 };

export function AdmDiagnostic({
  totals, rows,
}: {
  totals: { ligacoes: number; atendidas: number; interessados: number; entrevistas: number; realizadas: number; matriculas: number; perdidos: number };
  rows: ProductivityRow[];
}) {
  const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");
  const taxaAtend = pct(totals.atendidas, totals.ligacoes);
  const convInter = pct(totals.interessados, totals.ligacoes);
  const convEntrev = pct(totals.entrevistas, totals.interessados);
  const convMatr = pct(totals.matriculas, totals.entrevistas);

  const alerts: { nome: string; msg: string }[] = [];
  for (const r of rows) {
    const total = r.ligacoes_feitas + r.ligacoes_atendidas + r.interessados_gerados + r.entrevistas_marcadas + r.matriculas;
    if (total === 0) { alerts.push({ nome: r.nome, msg: "Sem atividade no dia" }); continue; }
    if (r.ligacoes_feitas >= 30 && r.ligacoes_atendidas / Math.max(1, r.ligacoes_feitas) < 0.15) {
      alerts.push({ nome: r.nome, msg: `Baixa taxa de atendimento (${r.ligacoes_atendidas}/${r.ligacoes_feitas})` });
    }
    if (r.ligacoes_atendidas >= 15 && r.interessados_gerados / Math.max(1, r.ligacoes_atendidas) < 0.1) {
      alerts.push({ nome: r.nome, msg: `Muitas atendidas, poucos interessados (${r.interessados_gerados}/${r.ligacoes_atendidas})` });
    }
    if (r.entrevistas_marcadas >= 3 && r.matriculas === 0) {
      alerts.push({ nome: r.nome, msg: `${r.entrevistas_marcadas} entrevistas sem matrícula` });
    }
  }

  return (
    <div className="rounded-2xl border border-amber-400/30 bg-amber-500/5 p-5 space-y-5">
      <div className="flex items-center gap-2">
        <Target className="h-5 w-5 text-amber-400" />
        <h2 className="text-lg font-bold">Diagnóstico Comercial — Visão do ADM</h2>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard label="Taxa de atendimento" value={taxaAtend} hint="atendidas / ligações" />
        <KpiCard label="Ligação → Interessado" value={convInter} hint="interessados / ligações" />
        <KpiCard label="Interessado → Entrevista" value={convEntrev} hint="entrevistas / interessados" />
        <KpiCard label="Entrevista → Matrícula" value={convMatr} hint="matrículas / entrevistas" />
      </div>

      <div>
        <div className="text-sm font-semibold mb-2">Alertas de gargalo</div>
        {alerts.length === 0 ? (
          <div className="text-sm text-muted-foreground">Sem gargalos identificados no período.</div>
        ) : (
          <ul className="space-y-1.5">
            {alerts.map((a, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                <span className="font-semibold">{a.nome}</span>
                <span className="text-muted-foreground">— {a.msg}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function KpiCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-border bg-muted/40 p-3">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl md:text-3xl font-black tabular-nums">{value}</div>
      <div className="text-[10px] text-muted-foreground/80">{hint}</div>
    </div>
  );
}

export function DebugEntrevistasMarcadas({ start, end, rows }: { start: string; end: string; rows: ProductivityRow[] }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading, refetch, isFetching } = useQuery({
    enabled: open,
    queryKey: ["debug_entrev_marcadas", start, end],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("debug_entrevistas_marcadas" as never, {
        _start: start, _end: end, _vendedor_id: null,
      } as never);
      if (error) throw error;
      return (data ?? []) as Array<{ lead_id: string; owner_id: string; nome: string; interview_date: string; status: string }>;
    },
  });

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) m.set(r.vendedor_id, r.nome);
    return m;
  }, [rows]);

  const byOwner = useMemo(() => {
    const g = new Map<string, typeof data extends undefined ? never : NonNullable<typeof data>>();
    for (const l of data ?? []) {
      const arr = (g.get(l.owner_id) as any) ?? [];
      arr.push(l);
      g.set(l.owner_id, arr as any);
    }
    return g;
  }, [data]);

  return (
    <div className="rounded-2xl border border-sky-400/30 bg-sky-500/5 p-5 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="text-lg font-bold">🐛 Debug — Entrevistas Marcadas</div>
          <div className="text-xs text-muted-foreground">Lista os leads considerados na contagem, por vendedor, no período {start} → {end}.</div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => { setOpen(true); void refetch(); }}>
            {open ? (isFetching ? "Recarregando…" : "Recarregar") : "Carregar"}
          </Button>
          {open && <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Ocultar</Button>}
        </div>
      </div>

      {open && (
        isLoading ? (
          <div className="text-sm text-muted-foreground">Carregando…</div>
        ) : (data?.length ?? 0) === 0 ? (
          <div className="text-sm text-muted-foreground">Nenhum lead encontrado no período.</div>
        ) : (
          <div className="space-y-3">
            <div className="text-sm">Total no período: <b>{data!.length}</b> lead(s)</div>
            {Array.from(byOwner.entries()).map(([owner, leads]) => {
              const list = leads as Array<{ lead_id: string; nome: string; interview_date: string; status: string }>;
              return (
                <div key={owner} className="rounded-lg border border-border bg-muted/40 p-3">
                  <div className="font-semibold mb-2">{nameById.get(owner) ?? owner} — <span className="tabular-nums">{list.length}</span></div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground">
                        <tr><th className="text-left py-1 pr-3">Lead</th><th className="text-left py-1 pr-3">Data entrevista</th><th className="text-left py-1 pr-3">Status</th><th className="text-left py-1">Lead ID</th></tr>
                      </thead>
                      <tbody>
                        {list.map((l) => (
                          <tr key={l.lead_id} className="border-t border-white/5">
                            <td className="py-1 pr-3">{l.nome}</td>
                            <td className="py-1 pr-3 tabular-nums">{l.interview_date}</td>
                            <td className="py-1 pr-3">{l.status}</td>
                            <td className="py-1 font-mono text-muted-foreground">{l.lead_id}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}

export function GoalBar({ label, value, goal }: { label: string; value: number; goal: number }) {
  const pct = Math.min(100, (value / Math.max(1, goal)) * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-sm text-foreground/80">{label}</span>
        <span className="text-sm font-bold tabular-nums">{value} / {goal}</span>
      </div>
      <Progress value={pct} className="h-3 bg-muted" />
      <div className="mt-1 text-[11px] text-muted-foreground">{pct.toFixed(0)}% da meta</div>
    </div>
  );
}

export type TotalsShape = {
  ligacoes: number; atendidas: number; interessados: number;
  entrevistas: number; realizadas: number; matriculas: number; perdidos: number;
};

function safePct(num: number, den: number): number {
  if (!den || den <= 0) return 0;
  return (num / den) * 100;
}

function fmtPct(v: number): string {
  return `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export function RatesPanel({ totals, prev }: { totals: TotalsShape; prev?: TotalsShape }) {
  const rates = [
    { key: "agendamento", label: "Taxa de agendamento", hint: "agendadas ÷ interessados", value: safePct(totals.entrevistas, totals.interessados), prev: prev ? safePct(prev.entrevistas, prev.interessados) : undefined },
    { key: "comparecimento", label: "Taxa de comparecimento", hint: "realizadas ÷ agendadas", value: safePct(totals.realizadas, totals.entrevistas), prev: prev ? safePct(prev.realizadas, prev.entrevistas) : undefined },
    { key: "fechamento", label: "Taxa de fechamento", hint: "matrículas ÷ realizadas", value: safePct(totals.matriculas, totals.realizadas), prev: prev ? safePct(prev.matriculas, prev.realizadas) : undefined },
    { key: "geral", label: "Conversão geral", hint: "matrículas ÷ interessados", value: safePct(totals.matriculas, totals.interessados), prev: prev ? safePct(prev.matriculas, prev.interessados) : undefined },
  ];
  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-5">
      <div className="flex items-center gap-2 mb-4">
        <TrendingUp className="h-5 w-5 text-emerald-400" />
        <h2 className="text-lg font-bold">Taxas de conversão do período</h2>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {rates.map((r) => {
          const delta = r.prev !== undefined ? r.value - r.prev : null;
          return (
            <div key={r.key} className="rounded-xl border border-border bg-muted/40 p-4">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{r.label}</div>
              <div className="mt-1 text-3xl font-black tabular-nums">{fmtPct(r.value)}</div>
              <div className="text-[10px] text-muted-foreground">{r.hint}</div>
              {delta !== null && (
                <div className={`mt-1 flex items-center gap-1 text-xs ${delta > 0.05 ? "text-emerald-600" : delta < -0.05 ? "text-rose-600" : "text-muted-foreground"}`}>
                  {delta > 0.05 ? <TrendingUp className="h-3 w-3" /> : delta < -0.05 ? <TrendingDown className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                  <span>{delta > 0 ? "+" : ""}{delta.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p. vs anterior</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}



function cleanRows(list: ProductivityRow[]) {
  const seen = new Set<string>();
  return list.filter((r) => {
    if (!isRealSeller(r.nome) || seen.has(r.vendedor_id)) return false;
    seen.add(r.vendedor_id);
    return true;
  });
}

function sumTotals(list: ProductivityRow[]): TotalsShape {
  return list.reduce(
    (acc, r) => ({
      ligacoes: acc.ligacoes + r.ligacoes_feitas,
      atendidas: acc.atendidas + r.ligacoes_atendidas,
      interessados: acc.interessados + r.interessados_gerados,
      entrevistas: acc.entrevistas + r.entrevistas_marcadas,
      realizadas: acc.realizadas + (r.entrevistas_realizadas ?? 0),
      matriculas: acc.matriculas + r.matriculas,
      perdidos: acc.perdidos + (r.perdidos ?? 0),
    }),
    { ligacoes: 0, atendidas: 0, interessados: 0, entrevistas: 0, realizadas: 0, matriculas: 0, perdidos: 0 },
  );
}

/** Análises que saíram do Telão: taxas, metas do dia, diagnóstico e auditorias. */
export function AdmAnalyticsSection({ period, range, teamId, teamKey }: {
  period: Period; range: { start: string; end: string }; teamId: string | null; teamKey: string;
}) {
  const prevRange = useMemo(() => previousPeriodRange(period, range), [period, range]);
  const { data: raw = [] } = useQuery({
    queryKey: ["adm_analytics", range.start, range.end, teamKey],
    queryFn: () => fetchProductivity({ start: range.start, end: range.end, vendedorId: null, teamId }),
  });
  const { data: rawPrev = [] } = useQuery({
    queryKey: ["adm_analytics_prev", prevRange.start, prevRange.end, teamKey],
    queryFn: () => fetchProductivity({ start: prevRange.start, end: prevRange.end, vendedorId: null, teamId }),
  });
  const rows = useMemo(() => cleanRows(raw as ProductivityRow[]), [raw]);
  const totals = useMemo(() => sumTotals(rows), [rows]);
  const totalsPrev = useMemo(() => sumTotals(cleanRows(rawPrev as ProductivityRow[])), [rawPrev]);

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-bold">Análises da equipe</h2>
      <RatesPanel totals={totals} prev={totalsPrev} />
      {period === "hoje" && (
        <div className="rounded-2xl border border-border bg-muted/40 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Target className="h-5 w-5 text-amber-500" />
            <h2 className="text-lg font-bold">Metas do dia</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <GoalBar label="Ligações" value={totals.ligacoes} goal={TEAM_GOALS.ligacoes} />
            <GoalBar label="Entrevistas marcadas" value={totals.entrevistas} goal={TEAM_GOALS.entrevistas} />
            <GoalBar label="Matrículas" value={totals.matriculas} goal={TEAM_GOALS.matriculas} />
          </div>
        </div>
      )}
      <AdmDiagnostic totals={totals} rows={rows} />
      <DebugEntrevistasMarcadas start={range.start} end={range.end} rows={rows} />
      <InterestedAuditCard start={range.start} end={range.end} />
    </div>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  fetchProductivity,
  periodRange,
  previousPeriodRange,
  formatRangeLabel,
  PERIOD_LABELS,
  todayIso,
  type Period,
  type ProductivityRow,
} from "@/lib/productivity";
import { useTeams, primaryTeamId, teamParam, ALL_TEAMS } from "@/lib/teams";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Phone, PhoneCall, Sparkles, CalendarCheck, GraduationCap, Trophy, Maximize2, X, Flame, Target, Crown, Users, MessageCircle, Linkedin, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { scoreOf, fmtScore, isRealSeller } from "@/lib/scoring";
import { useScoreSettings, buildLegend } from "@/lib/score-settings";
import {
  useMyActiveGoal,
  useTeamActiveGoals,
  currentMonthYear,
  monthRange,
  monthLabel,
  computeGoalProgress,
  type EnrollmentGoal,
} from "@/lib/enrollment-goals";
import { TeamMissionCard } from "@/components/metas/TeamMissionCard";
import { referenceMonthOf } from "@/lib/team-mission";
import { useCareerBadges, type CareerBadgeInfo } from "@/lib/career";
import { CareerBadge } from "@/components/carreira/CareerBadge";
import { useRankedRows, useTeamMissionNumbers, type RankTab } from "@/components/telao/shared";
import { TeamMissionHero } from "@/components/telao/TeamMissionHero";
import { RankingBoard } from "@/components/telao/RankingBoard";
import { DailyHighlights, CareerStrip } from "@/components/telao/HighlightsAndCareer";
import { TelaoTicker } from "@/components/telao/TelaoTicker";
import { SellerPerformancePanel, type PanelSeller } from "@/components/telao/SellerPerformancePanel";
import { AnnualRetrospective } from "@/components/telao/AnnualRetrospective";




export const Route = createFileRoute("/_authenticated/placar-diario")({
  head: () => ({ meta: [
    { title: "Telão Comercial e Retrospectiva | CRM United" },
    { name: "description", content: "Produção da equipe United Idiomas, ranking comercial e conquistas na retrospectiva anual." },
    { property: "og:title", content: "Telão Comercial e Retrospectiva | CRM United" },
    { property: "og:description", content: "Resultados e reconhecimento da equipe United Idiomas." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PlacarDiario,
});

// Metas diárias do time (somatório de todos os vendedores)

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}


function PlacarDiario() {
  const { roles, user } = useAuth();
  const isAdmin = roles.includes("admin") || roles.includes("franqueado");
  const [view, setView] = useState<"live" | "annual">("live");

  const [period, setPeriod] = useState<Period>("hoje");
  const [customStart, setCustomStart] = useState<string>(todayIso());
  const [customEnd, setCustomEnd] = useState<string>(todayIso());
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [now, setNow] = useState(new Date());
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const { data: teams = [] } = useTeams();
  const [teamSel, setTeamSel] = useState<string>("");
  const effectiveTeam = teamSel || primaryTeamId(teams) || ALL_TEAMS;
  const teamId = teamParam(effectiveTeam);

  const range = useMemo(
    () => periodRange(period, customStart, customEnd),
    [period, customStart, customEnd],
  );
  const prevRange = useMemo(() => previousPeriodRange(period, range), [period, range]);
  const rangeLabel = useMemo(() => formatRangeLabel(range), [range]);
  const prevRangeLabel = useMemo(() => formatRangeLabel(prevRange), [prevRange]);
  const customInvalid = period === "custom" && customEnd < customStart;

  const { data: rowsRaw = [], dataUpdatedAt } = useQuery({
    enabled: view === "live" && !customInvalid,
    queryKey: ["placar_diario", range.start, range.end, effectiveTeam],
    queryFn: () => fetchProductivity({ start: range.start, end: range.end, vendedorId: null, teamId }),
    refetchInterval: 60_000,
  });

  const { data: rowsPrev = [] } = useQuery({
    enabled: view === "live" && compareEnabled && !customInvalid,
    queryKey: ["placar_diario_prev", prevRange.start, prevRange.end, effectiveTeam],
    queryFn: () => fetchProductivity({ start: prevRange.start, end: prevRange.end, vendedorId: null, teamId }),
  });


  // Realtime: atualiza assim que houver nova tentativa ou mudança de lead
  const queryClient = useQueryClient();
  useEffect(() => {
    if (view !== "live") return;
    const refreshMission = () => {
      void queryClient.invalidateQueries({ queryKey: ["mission_month_production"] });
      void queryClient.invalidateQueries({ queryKey: ["team_goal_summary"] });
    };
    const reloadSummary = () => {
      void (async () => {
        const { data } = await supabase.rpc("productivity_summary" as never, {
          _start: range.start, _end: range.end, _vendedor_id: null, _team_id: teamId,
        } as never);
        if (Array.isArray(data)) setLive(data as unknown as ProductivityRow[]);
      })();
    };
    // open to all authenticated
    const ch = supabase
      .channel("placar-diario")
      .on("postgres_changes", { event: "*", schema: "public", table: "prospect_attempts" }, reloadSummary)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "leads" }, () => {
        reloadSummary();
        refreshMission();
      })
      // Atividades automáticas de LinkedIn (LinkedIn Message Tracker)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "linkedin_message_events" }, reloadSummary)
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_events" }, refreshMission)
      .on("postgres_changes", { event: "*", schema: "public", table: "seller_enrollment_goals" }, refreshMission)
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, [range.start, range.end, teamId, queryClient, view]);


  const [live, setLive] = useState<ProductivityRow[] | null>(null);
  const rowsAll = (live ?? rowsRaw) as ProductivityRow[];
  // Filtra usuários técnicos (Placar, teste etc.) e deduplica por vendedor_id
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return rowsAll.filter((r) => {
      if (!isRealSeller(r.nome)) return false;
      if (seen.has(r.vendedor_id)) return false;
      seen.add(r.vendedor_id);
      return true;
    });
  }, [rowsAll]);

  // Cargo + estrelas do Plano de Carreira (sem duplicar dados)
  const careerBadges = useCareerBadges();

  const { points: scorePoints } = useScoreSettings();
  const scoreLegend = useMemo(() => buildLegend(scorePoints), [scorePoints]);

  const ranked = useMemo(() => {
    return [...rows]
      .map((r) => ({ ...r, score: scoreOf(r, scorePoints) }))
      .sort((a, b) => b.score - a.score);
  }, [rows, scorePoints]);


  // ---- Meta individual de matrícula (privada: somente auth.uid()) ----
  const nowMY = useMemo(() => currentMonthYear(), []);
  const monthR = useMemo(() => monthRange(nowMY.month, nowMY.year), [nowMY]);
  const { data: myGoal = null } = useMyActiveGoal(nowMY.month, nowMY.year);
  // Mês de referência da missão coletiva: derivado do período exibido (ex.: mês passado)
  const missionRef = useMemo(() => referenceMonthOf(range), [range]);


  // ---- Metas da equipe (somente admin/franqueado; RLS garante o resto) ----
  const teamGoalsQ = useTeamActiveGoals(nowMY.month, nowMY.year, isAdmin);
  const goalsBySeller = useMemo(() => {
    const m = new Map<string, EnrollmentGoal>();
    for (const g of teamGoalsQ.data ?? []) m.set(g.seller_id, g);
    return m;
  }, [teamGoalsQ.data]);

  const { data: monthRows = [] } = useQuery({
    enabled: view === "live",
    queryKey: ["placar_mes_metas", monthR.start, monthR.end, effectiveTeam],
    queryFn: () => fetchProductivity({ start: monthR.start, end: monthR.end, vendedorId: null, teamId: teamId }),
    refetchInterval: 60_000,
  });
  const monthDoneById = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of monthRows as ProductivityRow[]) m.set(r.vendedor_id, r.matriculas);
    return m;
  }, [monthRows]);

  // Maior % da meta entre vendedores com meta ativa (somente admin)
  const bestGoalPct = useMemo(() => {
    if (!isAdmin) return null;
    let best: { row: ProductivityRow; done: number; target: number; pct: number } | null = null;
    for (const r of rows) {
      const g = goalsBySeller.get(r.vendedor_id);
      if (!g || g.target_enrollments <= 0) continue;
      const done = monthDoneById.get(r.vendedor_id) ?? 0;
      const pct = (done / g.target_enrollments) * 100;
      if (!best || pct > best.pct) best = { row: r, done, target: g.target_enrollments, pct };
    }
    return best;
  }, [isAdmin, rows, goalsBySeller, monthDoneById]);

  const [selectedSeller, setSelectedSeller] = useState<(ProductivityRow & { score: number }) | null>(null);
  const [panelSeller, setPanelSeller] = useState<PanelSeller | null>(null);

  const sumTotals = (list: ProductivityRow[]) => list.reduce(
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
  const totals = useMemo(() => sumTotals(rows), [rows]);
  const prevRows = useMemo(() => {
    const seen = new Set<string>();
    return (rowsPrev as ProductivityRow[]).filter((r) => {
      if (!isRealSeller(r.nome)) return false;
      if (seen.has(r.vendedor_id)) return false;
      seen.add(r.vendedor_id);
      return true;
    });
  }, [rowsPrev]);
  const totalsPrev = useMemo(() => sumTotals(prevRows), [prevRows]);


  const top = (key: keyof ProductivityRow) => {
    let best: ProductivityRow | null = null;
    for (const r of rows) {
      const v = r[key] as number;
      if (v > 0 && (!best || (best[key] as number) < v)) best = r;
    }
    return best;
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setFullscreen(true);
      } else {
        await document.exitFullscreen();
        setFullscreen(false);
      }
    } catch { /* ignore */ }
  };


  const lastUpdate = new Date(dataUpdatedAt || now);
  const dateLabel = now.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

  // ---- Telão: ranking Hoje / Semana / Mês e números da missão (mesmas fontes) ----
  const [rankTab, setRankTab] = useState<RankTab>("hoje");
  const rankToday = useRankedRows("hoje", effectiveTeam, teamId, view === "live");
  const rankWeek = useRankedRows("semana", effectiveTeam, teamId, view === "live");
  const rankMonth = useRankedRows("mes", effectiveTeam, teamId, view === "live");
  const activeRank = rankTab === "hoje" ? rankToday : rankTab === "semana" ? rankWeek : rankMonth;
  const missionNums = useTeamMissionNumbers(teamId);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-telao-bg bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--telao-blue)_14%,transparent),transparent_60%)] text-white">
      {/* Top bar */}
      <div className="sticky top-0 z-10 border-b border-telao-border bg-telao-bg/85 backdrop-blur">
      {view === "live" && <TelaoTicker
        today={rankToday.ranked}
        week={rankWeek.ranked}
        month={rankMonth.ranked}
        careerBadges={careerBadges}
        weekTarget={missionNums.weekTarget}
        weekRemaining={missionNums.weekRemaining}
      />}
      <div className="px-3 py-3 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Trophy className="h-6 w-6 text-amber-400" />
            <div>
              <div className="text-xs uppercase tracking-widest text-white/60">Telão Comercial</div>
              <div className="text-lg font-bold leading-tight">{view === "live" ? `Placar Comercial — ${PERIOD_LABELS[period]}` : "Curiosidades e retrospectiva"}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {view === "live" && <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger className="h-9 w-[200px] border-white/20 bg-transparent text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
                  <SelectItem key={p} value={p}>{PERIOD_LABELS[p]}</SelectItem>
                ))}
              </SelectContent>
            </Select>}
            {isAdmin && teams.length > 1 && (
              <Select value={effectiveTeam} onValueChange={setTeamSel}>
                <SelectTrigger className="h-9 w-[200px] border-white/20 bg-transparent text-white">
                  <SelectValue placeholder="Equipe" />
                </SelectTrigger>
                <SelectContent>
                  {teams.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  <SelectItem value={ALL_TEAMS}>Todas as equipes</SelectItem>
                </SelectContent>
              </Select>
            )}
            {view === "live" && period === "custom" && (
              <div className="flex items-end gap-2">
                <div>
                  <Label className="text-[10px] uppercase tracking-wider text-white/60">De</Label>
                  <Input
                    type="date"
                    value={customStart}
                    max={customEnd}
                    onChange={(e) => {
                      const v = e.target.value;
                      setCustomStart(v);
                      if (customEnd < v) setCustomEnd(v);
                    }}
                    className="h-9 w-[150px] border-white/20 bg-transparent text-white"
                  />
                </div>
                <div>
                  <Label className="text-[10px] uppercase tracking-wider text-white/60">Até</Label>
                  <Input
                    type="date"
                    value={customEnd}
                    min={customStart}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="h-9 w-[150px] border-white/20 bg-transparent text-white"
                  />
                </div>
              </div>
            )}
            {view === "live" && <label className="flex items-center gap-2 rounded-md border border-white/20 px-3 py-1.5 text-xs text-white/80">
              <Switch checked={compareEnabled} onCheckedChange={setCompareEnabled} />
              Comparar com período anterior
            </label>}
            <Button size="sm" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10" onClick={toggleFullscreen}>
              {fullscreen ? <X className="h-4 w-4 mr-1" /> : <Maximize2 className="h-4 w-4 mr-1" />}
              {fullscreen ? "Sair" : "Modo Telão"}
            </Button>
            {user && (
              <Button size="sm" variant="outline" className="border-telao-cyan/40 bg-telao-cyan/10 text-telao-cyan hover:bg-telao-cyan/20"
                onClick={() => {
                  const me = rows.find((r) => r.vendedor_id === user.id);
                  setPanelSeller({ vendedor_id: user.id, nome: me?.nome ?? "Meu desempenho", avatar_url: me?.avatar_url ?? null });
                }}>
                📊 Meu desempenho
              </Button>
            )}
            <Link to="/placar-hall-da-fama">
              <Button size="sm" variant="outline" className="border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20">
                🏛️ Hall da Fama
              </Button>
            </Link>

            <Link to="/dashboard">
              <Button size="sm" variant="ghost" className="text-white hover:bg-white/10">Voltar</Button>
            </Link>
          </div>
        </div>
        {view === "live" && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/70">
          <span>
            Período consultado: <b className="text-white">{PERIOD_LABELS[period]}</b> — {rangeLabel}
          </span>
          {compareEnabled && (
            <span className="text-white/50">vs. período anterior: {prevRangeLabel}</span>
          )}
          {customInvalid && (
            <span className="text-rose-400">A data final não pode ser menor que a inicial.</span>
          )}
        </div>}
        <div role="tablist" aria-label="Visão do Telão" className="mt-3 flex flex-wrap gap-2">
          <Button role="tab" aria-selected={view === "live"} aria-controls="telao-live" variant="ghost" onClick={() => setView("live")} className={view === "live" ? "bg-telao-blue text-primary-foreground" : "text-primary-foreground/60"}><Trophy className="mr-2 h-4 w-4" />Placar ao vivo</Button>
          <Button role="tab" aria-selected={view === "annual"} aria-controls="telao-annual" variant="ghost" onClick={() => setView("annual")} className={view === "annual" ? "bg-telao-gold/20 text-telao-gold" : "text-primary-foreground/60"}><Crown className="mr-2 h-4 w-4" />Curiosidades e retrospectiva</Button>
        </div>
      </div>
      </div>

      <div className="px-3 py-5 md:px-6 space-y-5 max-w-[1800px] mx-auto">
        {view === "annual" ? <div id="telao-annual" role="tabpanel"><AnnualRetrospective teamId={teamId} today={now.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })} /></div> : <div id="telao-live" role="tabpanel" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-[0.25em] text-white/50">{dateLabel}</div>
            <h1 className="flex items-center gap-3 text-2xl md:text-4xl font-black tracking-tight">
              <span className="relative flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-telao-red opacity-60" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-telao-red" />
              </span>
              Placar Comercial ao vivo
            </h1>
          </div>
          <div className="text-right text-xs text-white/50">
            <div>Atualizado em tempo real</div>
            <div>Última atualização: {lastUpdate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</div>
          </div>
        </div>

        {/* 1. Missão */}
        <TeamMissionHero teamId={teamId} teamName={teams.find((t) => t.id === effectiveTeam)?.name ?? "Equipe"} />

        {/* 2. Ranking */}
        <RankingBoard
          tab={rankTab}
          onTab={setRankTab}
          ranked={activeRank.ranked}
          loading={activeRank.isLoading}
          userId={user?.id}
          careerBadges={careerBadges}
          onSelect={isAdmin ? (r) => setSelectedSeller(r) : undefined}
        />

        {/* 3. Produção do time — apenas ADM/Franqueado */}
        {isAdmin && (
          <div className="space-y-3">
            <div className="text-xs font-black uppercase tracking-[0.18em] text-white/70">Produção do time · {PERIOD_LABELS[period]}</div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <BigStat icon={<Phone className="h-5 w-5" />} label="Ligações" value={totals.ligacoes} prev={compareEnabled ? totalsPrev.ligacoes : undefined} color="from-sky-500/30 to-sky-700/10" />
              <BigStat icon={<PhoneCall className="h-5 w-5" />} label="Atendidas" value={totals.atendidas} prev={compareEnabled ? totalsPrev.atendidas : undefined} color="from-emerald-500/30 to-emerald-700/10" />
              <BigStat icon={<Sparkles className="h-5 w-5" />} label="Interessados" value={totals.interessados} prev={compareEnabled ? totalsPrev.interessados : undefined} color="from-amber-500/30 to-amber-700/10" />
              <BigStat icon={<CalendarCheck className="h-5 w-5" />} label="Agendadas" value={totals.entrevistas} prev={compareEnabled ? totalsPrev.entrevistas : undefined} color="from-violet-500/30 to-violet-700/10" />
              <BigStat icon={<CalendarCheck className="h-5 w-5" />} label="Realizadas" value={totals.realizadas} prev={compareEnabled ? totalsPrev.realizadas : undefined} color="from-fuchsia-500/30 to-fuchsia-700/10" />
              <BigStat icon={<GraduationCap className="h-5 w-5" />} label="Matrículas" value={totals.matriculas} prev={compareEnabled ? totalsPrev.matriculas : undefined} color="from-rose-500/30 to-rose-700/10" />
            </div>
          </div>
        )}

        {/* 4. Reconhecimento */}
        <DailyHighlights rows={rows} periodLabel={PERIOD_LABELS[period]} />

        {/* 5. Carreira */}
        <CareerStrip ranked={rankMonth.ranked} careerBadges={careerBadges} />

        {/* 6. Detalhes de gestão — recolhidos para manter o Telão limpo */}
        <details className="group rounded-2xl border border-white/10 bg-white/[0.03]">
          <summary className="cursor-pointer list-none px-4 py-3 text-xs font-black uppercase tracking-[0.18em] text-white/50 hover:text-white/80">
            Detalhes da missão e metas <span className="ml-1 group-open:hidden">▸</span><span className="ml-1 hidden group-open:inline">▾</span>
          </summary>
          <div className="space-y-5 p-4 pt-0">
        <TeamMissionCard
          month={missionRef.month}
          year={missionRef.year}
          teamId={teamId}
          teamName={teams.find((t) => t.id === effectiveTeam)?.name ?? "Equipe"}
          isAdmin={isAdmin}
          periodLabel={PERIOD_LABELS[period]}
          periodRange={range}
          periodEnrollments={totals.matriculas}
          showPeriodLine={period !== "mes"}
          telao={fullscreen}
        />
        {isAdmin && bestGoalPct !== undefined && (
          <GoalHighlight best={bestGoalPct} loading={teamGoalsQ.isLoading} error={!!teamGoalsQ.error} />
        )}
        {isAdmin && (
          <FullRanking
            ranked={ranked}
            onSelect={(r) => setSelectedSeller(r)}
            goalsBySeller={goalsBySeller}
            monthDoneById={monthDoneById}
            goalsLoading={teamGoalsQ.isLoading}
            goalsError={!!teamGoalsQ.error}
            goalMonthLabel={monthLabel(nowMY.month, nowMY.year)}
            careerBadges={careerBadges}
          />
        )}
          </div>
        </details>
        </div>}
      </div>

      <SellerDetailDialog
        seller={selectedSeller}
        period={period}
        onClose={() => setSelectedSeller(null)}
        onOpenPanel={(s) => { setSelectedSeller(null); setPanelSeller(s); }}
      />
      <SellerPerformancePanel seller={panelSeller} onClose={() => setPanelSeller(null)} />
    </div>
  );
}


function BigStat({ icon, label, value, prev, color }: { icon: React.ReactNode; label: string; value: number; prev?: number; color: string }) {
  const showDelta = typeof prev === "number";
  const delta = showDelta ? value - (prev as number) : 0;
  const pct = showDelta ? ((prev as number) === 0 ? (value > 0 ? 100 : 0) : (delta / (prev as number)) * 100) : 0;
  const trendIcon = delta > 0 ? <TrendingUp className="h-3 w-3" /> : delta < 0 ? <TrendingDown className="h-3 w-3" /> : <Minus className="h-3 w-3" />;
  const trendColor = delta > 0 ? "text-emerald-300" : delta < 0 ? "text-rose-300" : "text-white/50";
  return (
    <div className={`rounded-2xl border border-white/10 bg-gradient-to-br ${color} p-4`}>
      <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-white/70">{icon}{label}</div>
      <div className="mt-2 text-4xl md:text-5xl font-black tabular-nums">{value}</div>
      {showDelta && (
        <div className={`mt-1 flex items-center gap-1 text-[11px] tabular-nums ${trendColor}`}>
          {trendIcon}
          <span>{delta >= 0 ? "+" : ""}{delta} ({pct >= 0 ? "+" : ""}{pct.toFixed(0)}%)</span>
          <span className="text-white/40">vs. anterior ({prev})</span>
        </div>
      )}
    </div>
  );
}



function Highlight({ title, row, field }: { title: string; row: ProductivityRow | null; field: keyof ProductivityRow }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-amber-400 to-orange-600 font-bold text-slate-900">
        {row?.avatar_url
          ? <img src={row.avatar_url} alt="" className="h-full w-full object-cover" />
          : (row ? initials(row.nome) : "—")}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-wider text-white/60">{title}</div>
        <div className="truncate font-semibold">{row?.nome ?? "—"}</div>
      </div>
      <div className="text-2xl font-black tabular-nums">{row ? (row[field] as number) : 0}</div>
    </div>
  );
}

/** Meta mensal resumida no card do pódio (admin/franqueado). */
function GoalMini({ goal, done, loading, error }: {
  goal: EnrollmentGoal | null;
  done: number;
  loading: boolean;
  error: boolean;
}) {
  if (loading) return <div className="mt-1 text-[11px] text-white/40">Carregando meta…</div>;
  if (error) return <div className="mt-1 text-[11px] text-rose-300">Não foi possível carregar as metas.</div>;
  if (!goal) return <div className="mt-1 text-[11px] text-white/40">Meta não definida</div>;
  const p = computeGoalProgress(done, goal.target_enrollments);
  return (
    <div className="mt-1.5 space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-white/70">
        <span className="tabular-nums">Matrículas: <b className="text-white">{p.done} de {p.target}</b></span>
        <span className="tabular-nums text-amber-300">{p.percentage.toFixed(0)}% da meta</span>
        <span className="tabular-nums">Faltam {p.remaining}</span>
      </div>
      <Progress value={p.barValue} className="h-1.5 bg-white/10" />
    </div>
  );
}

/** Destaque "Maior % da meta" (admin/franqueado). */
function GoalHighlight({ best, loading, error }: {
  best: { row: ProductivityRow; done: number; target: number; pct: number } | null;
  loading: boolean;
  error: boolean;
}) {
  const body = loading
    ? "Carregando metas…"
    : error
      ? "Não foi possível carregar as metas."
      : best
        ? `${best.done}/${best.target} · ${best.pct.toFixed(0)}%`
        : "Sem metas cadastradas";
  return (
    <div className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-amber-400 to-orange-600 font-bold text-slate-900">
        {best?.row.avatar_url
          ? <img src={best.row.avatar_url} alt="" className="h-full w-full object-cover" />
          : (best ? initials(best.row.nome) : <Target className="h-4 w-4" />)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-wider text-white/60">Maior % da meta</div>
        <div className="truncate font-semibold">{best?.row.nome ?? "—"}</div>
      </div>
      <div className={`text-right ${error ? "text-rose-300" : "text-white/80"} text-xs tabular-nums`}>{body}</div>
    </div>
  );
}

type RankedRow = ProductivityRow & { score: number };

function FullRanking({ ranked, onSelect, goalsBySeller, monthDoneById, goalsLoading, goalsError, goalMonthLabel, careerBadges }: {
  ranked: RankedRow[];
  careerBadges: Map<string, CareerBadgeInfo>;
  onSelect: (r: RankedRow) => void;
  goalsBySeller: Map<string, EnrollmentGoal>;
  monthDoneById: Map<string, number>;
  goalsLoading: boolean;
  goalsError: boolean;
  goalMonthLabel: string;
}) {

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
      <div className="flex items-center gap-2 mb-4">
        <Users className="h-5 w-5 text-sky-400" />
        <h2 className="text-lg font-bold">Ranking completo da equipe</h2>
        <span className="text-xs text-white/50 ml-2">Clique em um vendedor para ver os detalhes</span>
      </div>
      {ranked.length === 0 ? (
        <p className="text-white/60 text-sm">Nenhum vendedor no período.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-white/50 border-b border-white/10">
                <th className="py-2 pr-2 w-10">#</th>
                <th className="py-2 pr-2">Vendedor</th>
                <th className="py-2 px-2 text-right">Ligações</th>
                <th className="py-2 px-2 text-right">Atend.</th>
                <th className="py-2 px-2 text-right">Interes.</th>
                <th className="py-2 px-2 text-right">Entrev.</th>
                <th className="py-2 px-2 text-right">Matr.</th>
                <th className="py-2 px-2 text-right">WA</th>
                <th className="py-2 px-2 text-right">LI</th>
                <th className="py-2 px-2 text-right">Meta mensal<span className="ml-1 normal-case text-white/30">({goalMonthLabel})</span></th>
                <th className="py-2 pl-2 text-right">Pontos</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r, idx) => (
                <tr
                  key={r.vendedor_id}
                  onClick={() => onSelect(r)}
                  className="border-b border-white/5 hover:bg-white/5 cursor-pointer transition-colors"
                >
                  <td className="py-3 pr-2 font-bold text-white/70">{idx + 1}</td>
                  <td className="py-3 pr-2">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/20 bg-gradient-to-br from-sky-500 to-violet-600 flex items-center justify-center font-bold text-xs">
                        {r.avatar_url
                          ? <img src={r.avatar_url} alt="" className="h-full w-full object-cover" />
                          : <span>{initials(r.nome)}</span>}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{r.nome}</div>
                        <div className="mt-0.5"><CareerBadge info={careerBadges.get(r.vendedor_id)} /></div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.ligacoes_feitas}</td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.ligacoes_atendidas}</td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.interessados_gerados}</td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.entrevistas_marcadas}</td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.matriculas}</td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.whatsapps_checkout ?? 0}</td>
                  <td className="py-3 px-2 text-right tabular-nums">{r.linkedins_checkout ?? 0}</td>
                  <td className="py-3 px-2 text-right tabular-nums">
                    <GoalCell
                      goal={goalsBySeller.get(r.vendedor_id) ?? null}
                      done={monthDoneById.get(r.vendedor_id) ?? 0}
                      loading={goalsLoading}
                      error={goalsError}
                    />
                  </td>
                  <td className="py-3 pl-2 text-right font-black tabular-nums text-amber-300">{fmtScore(r.score)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Célula "Meta mensal" do ranking (admin/franqueado). */
function GoalCell({ goal, done, loading, error }: {
  goal: EnrollmentGoal | null;
  done: number;
  loading: boolean;
  error: boolean;
}) {
  if (loading) return <span className="text-white/40">…</span>;
  if (error) return <span className="text-rose-300 text-[11px]">erro ao carregar</span>;
  if (!goal) return <span className="text-white/40 text-[11px]">Meta não definida</span>;
  const p = computeGoalProgress(done, goal.target_enrollments);
  return (
    <span>
      {p.done} / {p.target}
      <span className="ml-1 text-[11px] text-amber-300">{p.percentage.toFixed(0)}%</span>
    </span>
  );
}



function SellerDetailDialog({
  seller, period, onClose, onOpenPanel,
}: {
  seller: RankedRow | null;
  period: Period;
  onClose: () => void;
  onOpenPanel: (s: PanelSeller) => void;
}) {
  const open = !!seller;
  const periodLabel = period === "hoje" ? "hoje" : period === "semana" ? "na semana" : "no mês";
  const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {seller ? `Resultados de ${seller.nome}` : ""}
            <span className="ml-2 text-xs font-normal text-muted-foreground">({periodLabel})</span>
          </DialogTitle>
        </DialogHeader>
        {seller && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-primary/30 bg-gradient-to-br from-sky-500 to-violet-600 flex items-center justify-center font-bold text-xl text-white">
                {seller.avatar_url
                  ? <img src={seller.avatar_url} alt="" className="h-full w-full object-cover" />
                  : <span>{initials(seller.nome)}</span>}
              </div>
              <div>
                <div className="text-lg font-bold">{seller.nome}</div>
                <div className="text-sm text-muted-foreground">{seller.email}</div>
              </div>
              <div className="ml-auto text-right">
                <div className="text-3xl font-black tabular-nums">{fmtScore(seller.score)}</div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">pontos</div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              <DetailStat icon={<Phone className="h-4 w-4" />} label="Ligações" value={seller.ligacoes_feitas} />
              <DetailStat icon={<PhoneCall className="h-4 w-4" />} label="Atendidas" value={seller.ligacoes_atendidas} />
              <DetailStat icon={<Sparkles className="h-4 w-4" />} label="Interessados" value={seller.interessados_gerados} />
              <DetailStat icon={<CalendarCheck className="h-4 w-4" />} label="Agendadas" value={seller.entrevistas_marcadas} />
              <DetailStat icon={<CalendarCheck className="h-4 w-4" />} label="Realizadas" value={seller.entrevistas_realizadas ?? 0} />
              <DetailStat icon={<GraduationCap className="h-4 w-4" />} label="Matrículas" value={seller.matriculas} />
              <DetailStat icon={<MessageCircle className="h-4 w-4" />} label="WhatsApps" value={seller.whatsapps_checkout ?? 0} />
              <DetailStat icon={<Linkedin className="h-4 w-4" />} label="LinkedIns" value={seller.linkedins_checkout ?? 0} />
            </div>

            <div>
              <div className="text-sm font-semibold mb-2">Taxas de conversão</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <ConvCard label="Atendimento" value={pct(seller.ligacoes_atendidas, seller.ligacoes_feitas)} hint="atend / lig" />
                <ConvCard label="Lig → Interes." value={pct(seller.interessados_gerados, seller.ligacoes_feitas)} hint="interes / lig" />
                <ConvCard label="Interes. → Agend." value={pct(seller.entrevistas_marcadas, seller.interessados_gerados)} hint="agend / interes" />
                <ConvCard label="Comparecimento" value={pct(seller.entrevistas_realizadas ?? 0, seller.entrevistas_marcadas)} hint="realiz / agend" />
                <ConvCard label="Fechamento" value={pct(seller.matriculas, seller.entrevistas_realizadas ?? 0)} hint="matr / realiz" />
              </div>
            </div>
            <Button className="w-full" onClick={() => onOpenPanel({ vendedor_id: seller.vendedor_id, nome: seller.nome, avatar_url: seller.avatar_url })}>
              📊 Abrir painel completo
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetailStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
        {icon}{label}
      </div>
      <div className="mt-1 text-2xl font-black tabular-nums">{value}</div>
    </div>
  );
}

function ConvCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-black tabular-nums">{value}</div>
      <div className="text-[10px] text-muted-foreground">{hint}</div>
    </div>
  );
}

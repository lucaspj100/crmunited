import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crown, Trophy, Sparkles, RefreshCw, Share2 } from "lucide-react";
import { RetrospectiveShareDialog } from "./RetrospectiveShareDialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { annualAwards, annualRows, currentSemester, RETROSPECTIVE_MANAGER_IDS, semesterKey, semesterLabel, semesterOptions, semesterRange, type AnnualAward, type EstimatedContract, type Semester } from "@/lib/annual-retrospective";
import { fetchSemesterMonths, fetchEstimatedContracts } from "@/lib/annual-retrospective-data";
import { initials } from "./shared";

const tones = ["text-telao-gold", "text-telao-cyan", "text-telao-green", "text-telao-orange", "text-telao-blue", "text-telao-violet", "text-telao-gold"];
function AwardCard({ award, tone, semester, crowned = true }: { award: AnnualAward; tone: string; semester: string; crowned?: boolean }) {
  const [tab, setTab] = useState<"champion" | "top3">("champion");
  const [sharing, setSharing] = useState(false);
  const canShare = tab === "top3" ? award.ranking.length > 0 : award.winners.length > 0;
  const format = (value: number) => award.unit === "BRL" ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : `${value.toLocaleString("pt-BR", { maximumFractionDigits: award.unit === "%" ? 1 : 0 })}${award.unit === "%" ? "%" : ""}`;
  return <article className="relative flex min-h-72 flex-col items-center rounded-lg border border-telao-border bg-telao-card px-5 pb-6 pt-8 text-center">
    <h3 className={`mb-3 text-sm font-bold uppercase ${tone}`}>{award.title}</h3>
    <div className="mb-8 flex flex-wrap items-center justify-center gap-1 border-b border-telao-border pb-1">
    <div role="tablist" aria-label={`Exibição · ${award.title}`} className="flex gap-1">
      <Button role="tab" aria-selected={tab === "champion"} variant="ghost" size="sm" onClick={() => setTab("champion")} className={tab === "champion" ? "bg-telao-gold/15 text-telao-gold" : "text-primary-foreground/60"}>Campeão</Button>
      <Button role="tab" aria-selected={tab === "top3"} variant="ghost" size="sm" onClick={() => setTab("top3")} className={tab === "top3" ? "bg-telao-gold/15 text-telao-gold" : "text-primary-foreground/60"}>Top 3</Button>
    </div>
      <Button variant="ghost" size="sm" disabled={!canShare} onClick={() => setSharing(true)} aria-label={`Compartilhar nas redes sociais · ${award.title}`} title="Compartilhar no Instagram e redes sociais" className="text-primary-foreground/60 hover:text-telao-gold"><Share2 className="mr-1 h-4 w-4" />Compartilhar</Button>
    </div>
    {sharing && <RetrospectiveShareDialog open onOpenChange={setSharing} award={award} mode={tab} semester={semester} formatValue={(v) => `${format(v)}${award.unit !== "%" && award.unit !== "BRL" ? ` ${award.unit}` : ""}`} crowned={crowned} />}
    <div role="tabpanel" className="flex min-h-60 w-full flex-col items-center">
    {tab === "top3" ? award.ranking.length > 0 ? <ol className="w-full space-y-5 text-left">
      {award.ranking.map((entry, index) => <li key={`${entry.row.vendedor_id}-${index}`} className="flex items-center gap-2">
        <span className={`w-6 shrink-0 text-sm font-bold ${tone}`}>{entry.position}º</span>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-telao-bg text-primary-foreground">{entry.row.avatar_url ? <img src={entry.row.avatar_url} alt={entry.row.nome} className="h-full w-full object-cover" /> : initials(entry.row.nome)}</div>
        <div className="min-w-0"><p className="break-words text-sm font-bold text-primary-foreground">{entry.row.nome.trim()}</p><p className={`break-words text-base font-bold tabular-nums ${tone}`}>{format(entry.value)}{award.unit !== "%" && award.unit !== "BRL" ? ` ${award.unit}` : ""}</p></div>
      </li>)}
    </ol> : <p className="my-auto text-sm text-primary-foreground/60">Sem base suficiente para este destaque</p> : award.winners.length > 0 ? <>
      <div className="flex flex-wrap justify-center gap-5">
        {award.winners.map((r) => <div key={r.vendedor_id} className="flex w-36 flex-col items-center">
          <div className="relative">
            {crowned && <Crown aria-label="Coroa de destaque" className="absolute -top-6 left-1/2 h-9 w-9 -translate-x-1/2 -rotate-6 fill-telao-gold/20 text-telao-gold" />}
            <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-telao-gold bg-telao-bg text-2xl font-bold text-primary-foreground">
              {r.avatar_url ? <img src={r.avatar_url} alt={r.nome} className="h-full w-full object-cover" /> : initials(r.nome)}
            </div>
          </div>
          <p className="mt-3 break-words text-base font-bold text-primary-foreground">{r.nome.trim()}</p>
        </div>)}
      </div>
      {award.winners.length > 1 && <p className="mt-2 text-xs text-telao-gold">Destaque compartilhado</p>}
      <p className={`mt-4 break-words font-black tabular-nums ${award.unit === "BRL" ? "text-2xl" : "text-4xl"} ${tone}`}>{format(award.value)}</p>
      {award.unit !== "%" && award.unit !== "BRL" && <p className="text-sm text-primary-foreground/70">{award.unit}</p>}
    </> : <p className="my-auto text-sm text-primary-foreground/60">Sem base suficiente para este destaque</p>}
    </div>
    <p className="mt-auto pt-4 text-xs leading-relaxed text-primary-foreground/55">{award.detail}</p>
  </article>;
}

export function AnnualRetrospective({ teamId, today }: { teamId: string | null; today: string }) {
  const options = useMemo(() => semesterOptions(today), [today]);
  const [semester, setSemester] = useState<Semester>(() => options[0] ?? currentSemester(today));
  const [withManager, setWithManager] = useState(true);
  const range = semesterRange(semester, today);
  const isCurrent = semesterKey(semester) === semesterKey(currentSemester(today));
  const query = useQuery({
    queryKey: ["semester_retrospective", semesterKey(semester), today, teamId],
    queryFn: () => fetchSemesterMonths(semester, today, teamId),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const completedMonth = isCurrent ? Number(today.slice(5, 7)) - 1 : 12;
  const contracts = useQuery({
    queryKey: ["semester_contract_rankings", semesterKey(semester), today, teamId, query.dataUpdatedAt],
    queryFn: () => fetchEstimatedContracts(semester, teamId, query.data ?? []),
    enabled: query.isSuccess,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const exclude = useMemo(() => withManager ? new Set<string>() : RETROSPECTIVE_MANAGER_IDS, [withManager]);
  const awards = useMemo(() => annualAwards(query.data ?? [], completedMonth, exclude), [query.data, completedMonth, exclude]);
  const total = useMemo(() => annualRows(query.data ?? []).reduce((n, r) => n + r.matriculas, 0), [query.data]);
  const contractAward = (key: string, title: string, entries: EstimatedContract[], detail: string): AnnualAward => ({
    key, title, unit: "BRL", value: entries[0]?.value ?? 0,
    winners: entries.filter((contract) => contract.value === entries[0]?.value).map((contract) => contract.seller),
    ranking: entries.map((contract, _index, list) => ({ row: contract.seller, value: contract.value, position: list.findIndex((entry) => entry.value === contract.value) + 1 })),
    detail,
  });
  const contractData = withManager ? contracts.data?.withManager : contracts.data?.withoutManager;
  const contractAwards = [
    contractAward("contracts", "Vendedor do maior contrato · estimativa", contractData?.largest ?? [], "Maior contrato de cada vendedor no semestre · taxa de entrada + material + 18 mensalidades. Estimativa, não receita recebida. Registros sob revisão não participam; coroa pendente de validação."),
    contractAward("contract-totals", "Soma dos contratos · estimativa", contractData?.totals ?? [], "Soma de todos os contratos elegíveis de cada vendedor no semestre · taxa de entrada + material + 18 mensalidades por aluno. Estimativa, não receita recebida. Curadoria aplicada; coroa pendente de validação."),
  ];
  const monthName = (m: number) => new Date(2026, m - 1, 1).toLocaleDateString("pt-BR", { month: "long" });
  const periodText = range ? `${isCurrent ? `Semestre em andamento · de ${monthName(range.months[0] ?? 1)} até ${today.split("-").reverse().join("/")}` : `De ${monthName(range.months[0] ?? 1)} a ${monthName(range.months[range.months.length - 1] ?? 12)}`}` : "";
  return <section aria-label="Retrospectiva do semestre" className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-telao-border pb-6">
      <div>
        <p className="mb-2 flex items-center gap-2 text-sm font-bold uppercase text-telao-gold"><Sparkles className="h-4 w-4" /> As conquistas da nossa equipe</p>
        <h1 className="text-3xl font-black text-primary-foreground md:text-4xl">Retrospectiva · {semesterLabel(semester)}</h1>
        <p className="mt-2 text-sm text-primary-foreground/60">{periodText} · resultados registrados no CRM</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Gestor no ranking" className="flex gap-1 rounded-md border border-telao-border bg-telao-card p-1">
          <Button variant="ghost" size="sm" aria-pressed={withManager} onClick={() => setWithManager(true)} className={withManager ? "bg-telao-gold/15 text-telao-gold" : "text-primary-foreground/60"}>Com gestor no ranking</Button>
          <Button variant="ghost" size="sm" aria-pressed={!withManager} onClick={() => setWithManager(false)} className={!withManager ? "bg-telao-gold/15 text-telao-gold" : "text-primary-foreground/60"}>Sem gestor no ranking</Button>
        </div>
        <Select value={semesterKey(semester)} onValueChange={(v) => { const found = options.find((o) => semesterKey(o) === v); if (found) setSemester(found); }}>
          <SelectTrigger aria-label="Semestre da retrospectiva" className="w-44 border-telao-border bg-telao-card text-primary-foreground"><SelectValue /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={semesterKey(o)} value={semesterKey(o)}>{semesterLabel(o)}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="ghost" size="icon" aria-label="Atualizar retrospectiva" title="Atualizar retrospectiva" disabled={query.isFetching} onClick={() => void query.refetch()} className="text-telao-cyan"><RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin motion-reduce:animate-none" : ""}`} /></Button>
      </div>
    </header>
    {query.isPending ? <div role="status" className="py-16 text-center text-primary-foreground/65">Reunindo as conquistas do semestre…</div> : query.isError ? <div role="alert" className="py-12 text-center text-telao-red">Não foi possível carregar a retrospectiva. Tente atualizar.</div> : <>
      <div className="flex items-center gap-4 py-2"><Trophy className="h-10 w-10 text-telao-gold" /><div><p className="text-3xl font-black tabular-nums text-primary-foreground">{total.toLocaleString("pt-BR")}</p><p className="text-sm text-primary-foreground/60">vendas da equipe no semestre</p></div></div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {contractAwards.map((award) => contracts.isPending || contracts.isError ? <article key={award.key} className="flex min-h-72 flex-col items-center rounded-lg border border-telao-border bg-telao-card p-6 text-center"><h3 className="text-sm font-bold uppercase text-telao-gold">{award.title}</h3><p role={contracts.isError ? "alert" : "status"} className="my-auto text-sm text-primary-foreground/60">{contracts.isError ? "Não foi possível carregar os valores." : "Calculando estimativas…"}</p></article> : <AwardCard key={`${award.key}-${semesterKey(semester)}-${teamId}`} award={award} tone="text-telao-gold" semester={semesterLabel(semester)} crowned={false} />)}
        {awards.map((award, index) => <AwardCard key={`${award.key}-${semesterKey(semester)}-${teamId}`} award={award} tone={tones[index] ?? "text-telao-gold"} semester={semesterLabel(semester)} />)}
      </div>
    </>}
  </section>;
}
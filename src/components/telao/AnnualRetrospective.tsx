import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crown, Trophy, Sparkles, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { annualAwards, annualRows, type AnnualAward, type EstimatedContract } from "@/lib/annual-retrospective";
import { fetchAnnualMonths, fetchEstimatedContracts } from "@/lib/annual-retrospective-data";
import { initials } from "./shared";

const tones = ["text-telao-gold", "text-telao-cyan", "text-telao-green", "text-telao-orange", "text-telao-blue", "text-telao-violet", "text-telao-gold"];
function AwardCard({ award, tone, crowned = true }: { award: AnnualAward; tone: string; crowned?: boolean }) {
  const [tab, setTab] = useState<"champion" | "top3">("champion");
  const format = (value: number) => award.unit === "BRL" ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : `${value.toLocaleString("pt-BR", { maximumFractionDigits: award.unit === "%" ? 1 : 0 })}${award.unit === "%" ? "%" : ""}`;
  return <article className="relative flex min-h-72 flex-col items-center rounded-lg border border-telao-border bg-telao-card px-5 pb-6 pt-8 text-center">
    <h3 className={`mb-3 text-sm font-bold uppercase ${tone}`}>{award.title}</h3>
    <div role="tablist" aria-label={`Exibição · ${award.title}`} className="mb-8 flex gap-1 border-b border-telao-border pb-1">
      <Button role="tab" aria-selected={tab === "champion"} variant="ghost" size="sm" onClick={() => setTab("champion")} className={tab === "champion" ? "bg-telao-gold/15 text-telao-gold" : "text-primary-foreground/60"}>Campeão</Button>
      <Button role="tab" aria-selected={tab === "top3"} variant="ghost" size="sm" onClick={() => setTab("top3")} className={tab === "top3" ? "bg-telao-gold/15 text-telao-gold" : "text-primary-foreground/60"}>Top 3</Button>
    </div>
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
  const currentYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const query = useQuery({
    queryKey: ["annual_retrospective", year, today, teamId],
    queryFn: () => fetchAnnualMonths(year, today, teamId),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const completedMonth = year === currentYear ? Number(today.slice(5, 7)) - 1 : 12;
  const contracts = useQuery({
    queryKey: ["annual_contract_rankings", year, today, teamId, query.dataUpdatedAt],
    queryFn: () => fetchEstimatedContracts(year, teamId, query.data ?? []),
    enabled: query.isSuccess,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const awards = useMemo(() => annualAwards(query.data ?? [], completedMonth), [query.data, completedMonth]);
  const total = useMemo(() => annualRows(query.data ?? []).reduce((n, r) => n + r.matriculas, 0), [query.data]);
  const contractAward = (key: string, title: string, entries: EstimatedContract[], detail: string): AnnualAward => ({
    key, title, unit: "BRL", value: entries[0]?.value ?? 0,
    winners: entries.filter((contract) => contract.value === entries[0]?.value).map((contract) => contract.seller),
    ranking: entries.map((contract, _index, list) => ({ row: contract.seller, value: contract.value, position: list.findIndex((entry) => entry.value === contract.value) + 1 })),
    detail,
  });
  const contractAwards = [
    contractAward("contracts", "Vendedor do maior contrato · estimativa", contracts.data?.largest ?? [], "Maior contrato de cada vendedor · matrícula + material + 18 mensalidades. Estimativa, não receita recebida. Registros sob revisão não participam; coroa pendente de validação."),
    contractAward("contract-totals", "Soma dos contratos · estimativa", contracts.data?.totals ?? [], "Soma de todos os contratos elegíveis de cada vendedor no ano · matrícula + material + 18 mensalidades por aluno. Estimativa, não receita recebida. Curadoria aplicada; coroa pendente de validação."),
  ];
  return <section aria-label="Retrospectiva anual" className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-telao-border pb-6">
      <div>
        <p className="mb-2 flex items-center gap-2 text-sm font-bold uppercase text-telao-gold"><Sparkles className="h-4 w-4" /> As conquistas da nossa equipe</p>
        <h1 className="text-3xl font-black text-primary-foreground md:text-4xl">Retrospectiva {year}</h1>
        <p className="mt-2 text-sm text-primary-foreground/60">{year === currentYear ? `Ano em andamento · até ${today.split("-").reverse().join("/")}` : "Janeiro a dezembro"} · resultados registrados no CRM</p>
      </div>
      <div className="flex items-center gap-3">
        <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger aria-label="Ano da retrospectiva" className="w-28 border-telao-border bg-telao-card text-primary-foreground"><SelectValue /></SelectTrigger>
          <SelectContent>{Array.from({ length: Math.max(1, currentYear - 2026 + 1) }, (_, i) => currentYear - i).map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="ghost" size="icon" aria-label="Atualizar retrospectiva" title="Atualizar retrospectiva" disabled={query.isFetching} onClick={() => void query.refetch()} className="text-telao-cyan"><RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin motion-reduce:animate-none" : ""}`} /></Button>
      </div>
    </header>
    {query.isPending ? <div role="status" className="py-16 text-center text-primary-foreground/65">Reunindo as conquistas do ano…</div> : query.isError ? <div role="alert" className="py-12 text-center text-telao-red">Não foi possível carregar a retrospectiva. Tente atualizar.</div> : <>
      <div className="flex items-center gap-4 py-2"><Trophy className="h-10 w-10 text-telao-gold" /><div><p className="text-3xl font-black tabular-nums text-primary-foreground">{total.toLocaleString("pt-BR")}</p><p className="text-sm text-primary-foreground/60">matrículas da equipe no ano</p></div></div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {contractAwards.map((award) => contracts.isPending || contracts.isError ? <article key={award.key} className="flex min-h-72 flex-col items-center rounded-lg border border-telao-border bg-telao-card p-6 text-center"><h3 className="text-sm font-bold uppercase text-telao-gold">{award.title}</h3><p role={contracts.isError ? "alert" : "status"} className="my-auto text-sm text-primary-foreground/60">{contracts.isError ? "Não foi possível carregar os valores." : "Calculando estimativas…"}</p></article> : <AwardCard key={`${award.key}-${year}-${teamId}`} award={award} tone="text-telao-gold" crowned={false} />)}
        {awards.map((award, index) => <AwardCard key={`${award.key}-${year}-${teamId}`} award={award} tone={tones[index] ?? "text-telao-gold"} />)}
      </div>
    </>}
  </section>;
}
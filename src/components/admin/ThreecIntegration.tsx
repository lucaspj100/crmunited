import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Headset, RefreshCw, Save, Trash2, ExternalLink } from "lucide-react";
import { toast } from "sonner";

const statuses: Record<string, string> = { processed: "Registrada", pending_agent: "Vendedor não vinculado", no_agent: "Sem agente" };

export function ThreecIntegration() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [agentId, setAgentId] = useState("");
  const [sellerId, setSellerId] = useState("");
  const query = useQuery({
    queryKey: ["threec-integration"], enabled: open, staleTime: 60_000,
    queryFn: async () => {
      const [links, calls, profiles, roles] = await Promise.all([
        supabase.from("threec_agent_links").select("agent_id, seller_id").order("agent_id"),
        supabase.from("threec_call_events").select("id, external_id, agent_id, agent_name, seller_id, status, called_at, phone, result, duration_seconds, recording_url, prospect_contact_id, lead_id").order("created_at", { ascending: false }).limit(30),
        supabase.from("profiles").select("id, full_name, email").order("full_name"),
        supabase.from("user_roles").select("user_id").eq("role", "vendedor"),
      ]);
      for (const response of [links, calls, profiles, roles]) if (response.error) throw new Error("Não foi possível carregar a integração.");
      const sellerIds = new Set((roles.data ?? []).map(r => r.user_id));
      return { links: links.data ?? [], calls: calls.data ?? [], sellers: (profiles.data ?? []).filter(p => sellerIds.has(p.id)) };
    },
  });
  const mutation = useMutation({
    mutationFn: async (action: { type: "save" } | { type: "delete"; id: string } | { type: "process"; id: string }) => {
      const response = action.type === "save"
        ? await supabase.from("threec_agent_links").upsert({ agent_id: agentId.trim(), seller_id: sellerId })
        : action.type === "delete"
          ? await supabase.from("threec_agent_links").delete().eq("agent_id", action.id)
          : await supabase.rpc("process_threec_call", { _id: action.id });
      if (response.error) throw new Error("Não foi possível salvar. Confira o vendedor e tente novamente.");
      return action.type === "process" ? response.data : action.type;
    },
    onSuccess: (result) => {
      toast.success(result === "pending_agent" ? "Vincule o agente a um vendedor primeiro." : "Integração atualizada.");
      void qc.invalidateQueries({ queryKey: ["threec-integration"] });
    },
    onError: (error) => toast.error(error.message),
  });
  const sellerName = (id: string | null) => {
    const seller = query.data?.sellers.find(s => s.id === id);
    return seller ? seller.full_name || seller.email || "Vendedor" : "Não vinculado";
  };
  return (
    <section className="border-t border-border py-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold flex items-center gap-2"><Headset className="h-5 w-5 text-primary" />3C Plus</h2>
        <Button variant="outline" size="sm" onClick={() => setOpen(!open)}>{open ? "Fechar" : "Gerenciar"}</Button>
      </div>
      {open && <>
        <form className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] items-end" onSubmit={e => { e.preventDefault(); if (agentId.trim() && sellerId) mutation.mutate({ type: "save" }); }}>
          <div className="space-y-1"><label htmlFor="threec-agent" className="text-sm font-medium">ID do agente no 3C Plus</label><Input id="threec-agent" maxLength={200} required value={agentId} onChange={e => setAgentId(e.target.value)} /></div>
          <div className="space-y-1"><label className="text-sm font-medium" htmlFor="threec-seller">Vendedor no CRM</label><Select value={sellerId} onValueChange={setSellerId}><SelectTrigger id="threec-seller" className="w-full"><SelectValue placeholder="Selecione o cadastro de vendedor" /></SelectTrigger><SelectContent>{query.data?.sellers.map(s => <SelectItem key={s.id} value={s.id}>{s.full_name ? `${s.full_name} · ${s.email}` : s.email}</SelectItem>)}</SelectContent></Select></div>
          <Button disabled={mutation.isPending || !agentId.trim() || !sellerId}><Save className="h-4 w-4" />Salvar vínculo</Button>
        </form>
        {query.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {query.isError && <p role="alert" className="text-sm text-destructive">{query.error.message}</p>}
        <div className="divide-y divide-border">{query.data?.links.map(link => <div key={link.agent_id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="text-sm">Agente {link.agent_id} · {sellerName(link.seller_id)}</span><Button variant="ghost" size="icon" aria-label={`Remover vínculo do agente ${link.agent_id}`} title="Remover vínculo" disabled={mutation.isPending} onClick={() => mutation.mutate({ type: "delete", id: link.agent_id })}><Trash2 className="h-4 w-4" /></Button></div>)}</div>
        <div className="flex items-center justify-between"><h3 className="font-medium">Últimas chamadas recebidas</h3><Button variant="ghost" size="icon" title="Atualizar chamadas" aria-label="Atualizar chamadas" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="h-4 w-4" /></Button></div>
        {query.data?.calls.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma chamada recebida.</p>}
        <div className="divide-y divide-border">{query.data?.calls.map(call => <div key={call.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 space-y-1"><div className="text-sm font-medium break-words">{call.agent_name ?? "Sem agente"} · {call.agent_id ?? "—"} · {sellerName(call.seller_id)}</div><div className="text-xs text-muted-foreground break-words">{new Date(call.called_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {call.phone} · {call.result ?? "Sem resultado"}{call.duration_seconds != null ? ` · ${call.duration_seconds}s` : ""}</div><Badge variant={call.status === "pending_agent" ? "secondary" : "outline"}>{statuses[call.status] ?? call.status}</Badge>{call.status === "processed" && !call.prospect_contact_id && !call.lead_id && <span className="ml-2 text-xs text-muted-foreground">Contato não encontrado na carteira</span>}</div>
          <div className="flex gap-1">{call.recording_url && <Button asChild variant="ghost" size="icon"><a href={call.recording_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" title="Ouvir gravação" aria-label="Ouvir gravação"><ExternalLink className="h-4 w-4" /></a></Button>}{call.status === "pending_agent" && <Button variant="outline" size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate({ type: "process", id: call.id })}><RefreshCw className="h-4 w-4" />Reprocessar</Button>}</div>
        </div>)}</div>
      </>}
    </section>
  );
}
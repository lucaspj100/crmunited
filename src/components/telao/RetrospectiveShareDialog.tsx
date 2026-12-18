import { forwardRef, useEffect, useRef, useState } from "react";
import { toPng } from "html-to-image";
import { toast } from "sonner";
import { Copy, Download, Loader2, Share2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useBrand } from "@/lib/brand";
import { TEAM_SIGNATURE, initialsOf, toDataUrl } from "@/lib/achievement-share";
import type { AnnualAward } from "@/lib/annual-retrospective";

type Mode = "champion" | "top3";
type Format = "story" | "feed";
const SIZES: Record<Format, { w: number; h: number; label: string; hint: string }> = {
  story: { w: 1080, h: 1920, label: "Story", hint: "9:16 · Instagram/WhatsApp" },
  feed: { w: 1080, h: 1080, label: "Feed", hint: "1:1 · Instagram/Facebook/LinkedIn" },
};
const MEDAL = ["#f4c542", "#cbd5e1", "#c2803f"];

type Person = { id: string; nome: string; position: number; value: number };
type CardProps = {
  format: Format; title: string; semester: string; mode: Mode; people: Person[]; photos: Record<string, string | null>;
  logo: string | null; showValue: boolean; formatValue: (n: number) => string; crowned: boolean; estimate: boolean;
};

const ShareCard = forwardRef<HTMLDivElement, CardProps>(function ShareCard(p, ref) {
  const { w, h } = SIZES[p.format];
  const story = p.format === "story";
  const u = 1080 / 1080;
  const photo = (person: Person, size: number, color: string) => <div style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", border: `${8 * u}px solid ${color}`, boxShadow: `0 0 ${50 * u}px ${color}55`, background: "linear-gradient(135deg,#1e3a8a,#0f172a)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
    {p.photos[person.id] ? <img src={p.photos[person.id] ?? ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ fontSize: size * 0.34, fontWeight: 900, color: "#fff" }}>{initialsOf(person.nome)}</span>}
  </div>;
  return <div ref={ref} style={{ width: w, height: h, background: "radial-gradient(circle at 50% 30%, #1e2a52 0%, #0b1226 60%, #060a17 100%)", color: "#fff", fontFamily: "Inter, system-ui, sans-serif", display: "flex", flexDirection: "column", alignItems: "center", padding: story ? "120px 80px" : "60px 70px", boxSizing: "border-box", textAlign: "center" }}>
    {p.logo ? <img src={p.logo} alt="" style={{ height: story ? 110 : 70, objectFit: "contain", marginBottom: story ? 50 : 24 }} /> : null}
    <div style={{ fontSize: story ? 34 : 26, letterSpacing: 6, fontWeight: 800, color: "#f4c542" }}>RETROSPECTIVA · {p.semester.toUpperCase()}</div>
    <div style={{ fontSize: story ? 78 : 56, fontWeight: 900, lineHeight: 1.05, marginTop: story ? 40 : 18, textTransform: "uppercase" }}>{p.mode === "top3" ? `Top 3 · ${p.title}` : p.title}</div>
    {p.estimate ? <div style={{ fontSize: story ? 26 : 20, color: "#ffffff99", marginTop: 12 }}>Estimativa com base nos registros do CRM</div> : null}
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: story ? 50 : 22, width: "100%" }}>
      {p.mode === "champion" ? <div style={{ display: "flex", gap: 40, justifyContent: "center", flexWrap: "wrap" }}>
        {p.people.map((person) => <div key={person.id} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          {p.crowned ? <div style={{ fontSize: story ? 110 : 70, lineHeight: 1, marginBottom: -10 }}>👑</div> : null}
          {photo(person, (story ? 440 : 300) / Math.max(1, Math.min(p.people.length, 2)), "#f4c542")}
          <div style={{ fontSize: story ? 64 : 44, fontWeight: 900, marginTop: 30 }}>{person.nome.trim()}</div>
        </div>)}
        {p.showValue && p.people[0] ? <div style={{ width: "100%", fontSize: story ? 110 : 76, fontWeight: 900, color: "#f4c542", marginTop: 10 }}>{p.formatValue(p.people[0].value)}</div> : null}
      </div> : p.people.map((person) => {
        const color = MEDAL[person.position - 1] ?? "#f4c542";
        return <div key={person.id} style={{ display: "flex", alignItems: "center", gap: story ? 40 : 28, width: "100%", background: "#ffffff0d", border: `2px solid ${color}55`, borderRadius: 32, padding: story ? "32px 40px" : "18px 30px", textAlign: "left" }}>
          <div style={{ fontSize: story ? 80 : 56, fontWeight: 900, color, width: story ? 120 : 90 }}>{person.position}º</div>
          {photo(person, story ? 200 : 130, color)}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: story ? 52 : 40, fontWeight: 900, lineHeight: 1.1 }}>{person.nome.trim()}</div>
            {p.showValue ? <div style={{ fontSize: story ? 46 : 34, fontWeight: 800, color }}>{p.formatValue(person.value)}</div> : null}
          </div>
        </div>;
      })}
    </div>
    <div style={{ fontSize: story ? 36 : 26, letterSpacing: 8, fontWeight: 900, color: "#f4c542" }}>{TEAM_SIGNATURE}</div>
  </div>;
});

export function buildRetrospectiveCaption(args: { title: string; semester: string; mode: Mode; names: string[] }) {
  const names = args.names.map((n) => n.trim().split(/\s+/)[0]).join(", ");
  const head = args.mode === "top3" ? `Top 3 · ${args.title} na retrospectiva do ${args.semester} da Equipe Fanáticos. 🏆\n\nParabéns, ${names}!` : `${args.title} na retrospectiva do ${args.semester} da Equipe Fanáticos. 👑\n\nParabéns, ${names}!`;
  return `${head}\n\nResultado construído com consistência, evolução e muito trabalho. Seguimos em busca do próximo nível. 🚀\n\n#EquipeFanáticos #Retrospectiva #Vendas #Performance #Resultados`;
}

export function RetrospectiveShareDialog({ open, onOpenChange, award, mode, semester, formatValue, crowned }: {
  open: boolean; onOpenChange: (v: boolean) => void; award: AnnualAward; mode: Mode; semester: string; formatValue: (n: number) => string; crowned: boolean;
}) {
  const { data: brand } = useBrand();
  const estimate = award.unit === "BRL";
  const title = award.title.replace(/\s*·\s*estimativa$/i, "");
  const people: Person[] = mode === "top3"
    ? award.ranking.map((e) => ({ id: e.row.vendedor_id, nome: e.row.nome, position: e.position, value: e.value }))
    : award.winners.map((r) => ({ id: r.vendedor_id, nome: r.nome, position: 1, value: award.value }));
  const [format, setFormat] = useState<Format>("story");
  const [showValue, setShowValue] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [logo, setLogo] = useState<string | null>(null);
  const [caption, setCaption] = useState(() => buildRetrospectiveCaption({ title, semester, mode, names: people.map((x) => x.nome) }));
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const avatars = mode === "top3" ? award.ranking.map((e) => e.row) : award.winners;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all(avatars.map(async (r) => [r.vendedor_id, r.avatar_url ? await toDataUrl(r.avatar_url) : null] as const)).then((entries) => { if (!cancelled) setPhotos(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open || !brand?.logo_url) return;
    let cancelled = false;
    void toDataUrl(brand.logo_url).then((d) => { if (!cancelled) setLogo(d); });
    return () => { cancelled = true; };
  }, [open, brand?.logo_url]);

  const size = SIZES[format];
  const scale = Math.min(340 / size.w, 520 / size.h);
  const slug = `${title}-${semester}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase().replace(/^-|-$/g, "");
  const fileName = `retrospectiva-${slug}-${mode}-${format}.png`;

  const render = async () => {
    if (!cardRef.current) throw new Error("Prévia indisponível.");
    const url = await toPng(cardRef.current, { width: size.w, height: size.h, pixelRatio: 1, cacheBust: true, style: { transform: "none", margin: "0" } });
    return await (await fetch(url)).blob();
  };
  const download = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = fileName; a.click();
    URL.revokeObjectURL(url);
  };
  const run = async (share: boolean) => {
    setBusy(true);
    try {
      const blob = await render();
      const file = new File([blob], fileName, { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (share && nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], text: caption });
        toast.success("Pronto para publicar.");
      } else {
        download(blob);
        if (share) {
          try { await navigator.clipboard.writeText(caption); } catch { /* sem permissão */ }
          toast.success("Este navegador não compartilha direto: imagem baixada e legenda copiada.");
        } else toast.success("Imagem baixada.");
      }
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) toast.error("Não foi possível gerar a imagem. Tente novamente.");
    } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(caption); toast.success("Legenda copiada."); } catch { toast.error("Não foi possível copiar. Selecione o texto manualmente."); }
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Compartilhar nas redes sociais</DialogTitle>
        <DialogDescription>{mode === "top3" ? "Top 3" : "Campeão"} · {award.title} · {semester}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex flex-col items-center gap-2">
          <div className="overflow-hidden rounded-xl border border-border shadow-lg" style={{ width: size.w * scale, height: size.h * scale }}>
            <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: size.w, height: size.h }}>
              <ShareCard ref={cardRef} format={format} title={title} semester={semester} mode={mode} people={people} photos={photos} logo={logo} showValue={showValue} formatValue={formatValue} crowned={crowned} estimate={estimate} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{size.label} · {size.w}×{size.h} · {size.hint}</p>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Formato</Label>
            <div className="grid grid-cols-2 gap-1">
              {(Object.keys(SIZES) as Format[]).map((f) => <Button key={f} type="button" size="sm" variant={format === f ? "default" : "outline"} onClick={() => setFormat(f)}>{SIZES[f].label}</Button>)}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Resultado na imagem</Label>
            <div role="group" aria-label="Resultado na imagem" className="grid grid-cols-2 gap-1">
              <Button type="button" size="sm" aria-pressed={showValue} variant={showValue ? "default" : "outline"} onClick={() => setShowValue(true)}>Mostrar número</Button>
              <Button type="button" size="sm" aria-pressed={!showValue} variant={!showValue ? "default" : "outline"} onClick={() => setShowValue(false)}>Esconder número</Button>
            </div>
            {estimate && showValue ? <p className="text-[11px] text-muted-foreground">O valor sai marcado como estimativa na imagem.</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="retro-share-caption" className="text-xs">Legenda da publicação</Label>
            <Textarea id="retro-share-caption" value={caption} onChange={(e) => setCaption(e.target.value)} rows={8} className="text-xs" />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Fechar</Button>
        <Button type="button" variant="outline" onClick={() => void copy()}><Copy className="mr-1 h-4 w-4" /> Copiar legenda</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run(false)}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />} Baixar imagem</Button>
        <Button type="button" disabled={busy} onClick={() => void run(true)}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Share2 className="mr-1 h-4 w-4" />} Compartilhar</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

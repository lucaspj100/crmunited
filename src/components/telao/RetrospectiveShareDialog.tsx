import { forwardRef, useEffect, useRef, useState, type ReactElement } from "react";
import { toPng } from "html-to-image";
import { toast } from "sonner";
import { Copy, Download, Loader2, Share2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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

const GOLD = "#f5c451";
const GOLD_DEEP = "#b8862b";

function Sunburst({ size, opacity }: { size: number; opacity: number }) {
  const rays = Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    const d = Math.PI / 28 / 1.6;
    const r = size / 2;
    const pt = (t: number) => `${r + Math.cos(t) * r * 1.5},${r + Math.sin(t) * r * 1.5}`;
    return <polygon key={i} points={`${r},${r} ${pt(a - d)} ${pt(a + d)}`} fill="url(#ray)" />;
  });
  return <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", opacity }}>
    <defs><radialGradient id="ray"><stop offset="0%" stopColor={GOLD} stopOpacity="0.55" /><stop offset="70%" stopColor={GOLD} stopOpacity="0" /></radialGradient></defs>
    {rays}
  </svg>;
}

function Laurel({ size }: { size: number }) {
  const c = size / 2;
  const R = size * 0.47;
  const leaves: ReactElement[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 14; i++) {
      const deg = 98 + i * 10;
      const t = ((side === -1 ? deg : 180 - deg) * Math.PI) / 180;
      const x = c + Math.cos(t) * R;
      const y = c + Math.sin(t) * R;
      const rot = (side === -1 ? deg + 90 + 28 : 180 - deg - 90 - 28);
      const scale = 1 - i * 0.03;
      leaves.push(<ellipse key={`${side}-${i}`} cx={x} cy={y} rx={size * 0.06 * scale} ry={size * 0.024 * scale} transform={`rotate(${rot} ${x} ${y})`} fill={i % 2 ? GOLD : GOLD_DEEP} />);
    }
  }
  return <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", left: 0, top: 0 }}>{leaves}</svg>;
}

function CrownIcon({ size }: { size: number }) {
  return <svg width={size} height={size * 0.72} viewBox="0 0 100 72">
    <defs><linearGradient id="crown" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffe9a8" /><stop offset="100%" stopColor={GOLD_DEEP} /></linearGradient></defs>
    <path d="M6 22 L28 44 L50 6 L72 44 L94 22 L86 62 L14 62 Z" fill="url(#crown)" stroke="#fff3c4" strokeWidth="2" strokeLinejoin="round" />
    <rect x="14" y="62" width="72" height="9" rx="3" fill={GOLD_DEEP} />
    {[6, 50, 94].map((x, i) => <circle key={i} cx={x} cy={i === 1 ? 6 : 22} r="6" fill="#fff3c4" />)}
  </svg>;
}

function Sparkles({ w, h, seed }: { w: number; h: number; seed: number }) {
  const pts = Array.from({ length: 26 }, (_, i) => {
    const r = (n: number) => { const x = Math.sin(seed * 97 + i * 13.37 + n * 7.1) * 10000; return x - Math.floor(x); };
    return { x: r(1) * w, y: r(2) * h, s: 3 + r(3) * 9, o: 0.25 + r(4) * 0.6 };
  });
  return <svg width={w} height={h} style={{ position: "absolute", inset: 0 }}>
    {pts.map((p, i) => <path key={i} d={`M${p.x} ${p.y - p.s * 2} Q${p.x} ${p.y} ${p.x + p.s * 2} ${p.y} Q${p.x} ${p.y} ${p.x} ${p.y + p.s * 2} Q${p.x} ${p.y} ${p.x - p.s * 2} ${p.y} Q${p.x} ${p.y} ${p.x} ${p.y - p.s * 2}Z`} fill={GOLD} opacity={p.o} />)}
  </svg>;
}

const ShareCard = forwardRef<HTMLDivElement, CardProps>(function ShareCard(p, ref) {
  const { w, h } = SIZES[p.format];
  const story = p.format === "story";
  const k = story ? 1 : 0.6;
  const avatar = (person: Person, size: number, ring: string) => <div style={{ width: size, height: size, borderRadius: "50%", padding: size * 0.035, background: `linear-gradient(160deg, #fff3c4, ${ring} 45%, ${GOLD_DEEP})`, boxShadow: `0 ${size * 0.06}px ${size * 0.2}px #00000088, 0 0 ${size * 0.25}px ${ring}55`, boxSizing: "border-box", flexShrink: 0 }}>
    <div style={{ width: "100%", height: "100%", borderRadius: "50%", overflow: "hidden", background: "linear-gradient(135deg,#1e3a8a,#0f172a)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {p.photos[person.id] ? <img src={p.photos[person.id] ?? ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ fontSize: size * 0.32, fontWeight: 900, color: "#fff" }}>{initialsOf(person.nome)}</span>}
    </div>
  </div>;
  const podium = p.mode === "top3" && p.people.length === 3 && p.people.map((x) => x.position).join() === "1,2,3";
  const headline = p.mode === "top3" ? "Top 3" : p.people.length > 1 ? "Destaques" : p.estimate ? "Destaque" : "Campeão";
  const titleSize = (story ? 92 : 60) * (p.title.length > 22 ? 0.82 : 1);

  const champion = () => {
    const many = p.people.length > 1;
    const size = (story ? 560 : 330) * (many ? 0.62 : 1);
    return <div style={{ display: "flex", gap: 50 * k, justifyContent: "center", flexWrap: "wrap" }}>
      {p.people.map((person) => <div key={person.id} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ position: "relative", width: size * 1.32, height: size * 1.32, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Laurel size={size * 1.32} />
          {p.crowned ? <div style={{ position: "absolute", top: -size * 0.12, left: "50%", transform: "translateX(-50%) rotate(-4deg)", filter: "drop-shadow(0 8px 16px #0009)" }}><CrownIcon size={size * 0.38} /></div> : null}
          {avatar(person, size, GOLD)}
        </div>
        <div style={{ marginTop: 18 * k, fontSize: (many ? 46 : 68) * k, fontWeight: 900, letterSpacing: -1, textShadow: "0 4px 20px #000a" }}>{person.nome.trim()}</div>
      </div>)}
    </div>;
  };

  const podiumView = () => {
    const order = [p.people[1], p.people[0], p.people[2]];
    const heights = [story ? 260 : 130, story ? 360 : 180, story ? 200 : 100];
    const colors = [MEDAL[1] ?? GOLD, MEDAL[0] ?? GOLD, MEDAL[2] ?? GOLD];
    return <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 24 * k, width: "100%" }}>
      {order.map((person, i) => person ? <div key={person.id} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
        {i === 1 && p.crowned ? <div style={{ marginBottom: -8 * k }}><CrownIcon size={(story ? 130 : 80)} /></div> : null}
        {avatar(person, story ? (i === 1 ? 340 : 260) : (i === 1 ? 170 : 126), colors[i] ?? GOLD)}
        <div style={{ marginTop: 18 * k, fontSize: (i === 1 ? 42 : 36) * k, fontWeight: 900, lineHeight: 1.1, minHeight: 92 * k }}>{person.nome.trim()}</div>
        {p.showValue ? <div style={{ fontSize: 36 * k, fontWeight: 900, color: colors[i] }}>{p.formatValue(person.value)}</div> : null}
        <div style={{ marginTop: 16 * k, width: "100%", height: heights[i], borderRadius: `${24 * k}px ${24 * k}px 0 0`, background: `linear-gradient(180deg, ${colors[i]} 0%, ${colors[i]}55 55%, #ffffff05 100%)`, display: "flex", justifyContent: "center", paddingTop: 18 * k, boxSizing: "border-box", boxShadow: `inset 0 2px 0 #ffffffaa` }}>
          <span style={{ fontSize: (i === 1 ? 120 : 96) * k, fontWeight: 900, color: "#0b1226", lineHeight: 1 }}>{person.position}º</span>
        </div>
      </div> : null)}
    </div>;
  };

  const listView = () => <div style={{ display: "flex", flexDirection: "column", gap: 26 * k, width: "100%" }}>
    {p.people.map((person) => {
      const color = MEDAL[person.position - 1] ?? GOLD;
      return <div key={person.id} style={{ display: "flex", alignItems: "center", gap: 34 * k, background: "linear-gradient(90deg, #ffffff14, #ffffff05)", border: `2px solid ${color}66`, borderRadius: 999, padding: `${16 * k}px ${40 * k}px ${16 * k}px ${16 * k}px`, textAlign: "left" }}>
        {avatar(person, 170 * k, color)}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 46 * k, fontWeight: 900, lineHeight: 1.1 }}>{person.nome.trim()}</div>
          {p.showValue ? <div style={{ fontSize: 38 * k, fontWeight: 800, color }}>{p.formatValue(person.value)}</div> : null}
        </div>
        <div style={{ fontSize: 90 * k, fontWeight: 900, color }}>{person.position}º</div>
      </div>;
    })}
  </div>;

  return <div ref={ref} style={{ position: "relative", overflow: "hidden", width: w, height: h, background: "radial-gradient(ellipse at 50% 38%, #24336b 0%, #0d1530 48%, #05070f 100%)", color: "#fff", fontFamily: "Inter, system-ui, sans-serif", boxSizing: "border-box", textAlign: "center" }}>
    <div style={{ position: "absolute", left: "50%", top: story ? "46%" : "52%", transform: "translate(-50%,-50%)", width: 1600, height: 1600, display: "flex", alignItems: "center", justifyContent: "center" }}><Sunburst size={1600} opacity={0.55} /></div>
    <Sparkles w={w} h={h} seed={p.title.length + p.people.length} />
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: h * 0.35, background: "linear-gradient(0deg, #05070f 10%, #05070f00)" }} />
    <div style={{ position: "absolute", inset: 28 * k, border: `2px solid ${GOLD}66`, borderRadius: 36 * k }} />
    <div style={{ position: "absolute", inset: 40 * k, border: `1px solid ${GOLD}33`, borderRadius: 28 * k }} />
    <div style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", padding: story ? "110px 90px 100px" : "60px 80px 50px", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18 * k, fontSize: story ? 30 : 22, letterSpacing: story ? 5 : 5, whiteSpace: "nowrap", fontWeight: 800, color: GOLD }}>
        <span style={{ width: 50 * k, height: 2, background: GOLD }} />RETROSPECTIVA · {p.semester.toUpperCase()}<span style={{ width: 50 * k, height: 2, background: GOLD }} />
      </div>
      <div style={{ marginTop: 26 * k, fontSize: (story ? 46 : 32), fontWeight: 700, letterSpacing: 14 * k, color: "#ffffffcc", textTransform: "uppercase" }}>{headline}</div>
      <div style={{ marginTop: 4, fontSize: titleSize, fontWeight: 900, lineHeight: 1, letterSpacing: -2, textTransform: "uppercase", color: "#fff6d8", textShadow: `0 0 40px ${GOLD}66, 0 6px 0 ${GOLD_DEEP}` }}>{p.title}</div>
      {p.estimate ? <div style={{ marginTop: 18 * k, fontSize: 26 * k + 4, color: "#ffffffa0", border: "1px solid #ffffff40", borderRadius: 999, padding: `${6 * k}px ${22 * k}px` }}>Estimativa com base nos registros do CRM</div> : null}
      <div style={{ flex: 1, width: "100%", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center" }}>
        {p.mode === "champion" ? champion() : podium ? podiumView() : listView()}
        {p.mode === "champion" && p.showValue && p.people[0] ? <div style={{ marginTop: 26 * k, padding: `${14 * k}px ${54 * k}px`, borderRadius: 999, background: `linear-gradient(180deg, #ffe9a8, ${GOLD} 50%, ${GOLD_DEEP})`, color: "#0b1226", fontSize: (story ? 96 : 64), fontWeight: 900, boxShadow: `0 10px 40px ${GOLD}55` }}>{p.formatValue(p.people[0].value)}</div> : null}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 24 * k }}>
        {p.logo ? <div style={{ width: 96 * k + 10, height: 96 * k + 10, borderRadius: "50%", overflow: "hidden", border: `3px solid ${GOLD}`, background: "#000", display: "flex", alignItems: "center", justifyContent: "center" }}><img src={p.logo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /></div> : null}
        <div style={{ textAlign: "left" }}>
          <div style={{ fontSize: 34 * k + 4, letterSpacing: 8 * k, fontWeight: 900, color: GOLD }}>{TEAM_SIGNATURE}</div>
          <div style={{ fontSize: 22 * k + 4, color: "#ffffffaa", letterSpacing: 2 }}>Fanáticos por resultado. Obcecados por evolução.</div>
        </div>
      </div>
    </div>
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
              <ShareCard ref={cardRef} format={format} title={title} semester={semester} mode={mode} people={people} photos={photos} logo={logo} showValue={showValue && !estimate} formatValue={formatValue} crowned={crowned} estimate={estimate} />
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
          {estimate ? <p className="text-[11px] text-muted-foreground">Os valores em reais são estimativas e não aparecem na imagem.</p> : <div className="flex items-center justify-between gap-3">
            <Label htmlFor="retro-share-value" className="text-xs">Mostrar o número na imagem</Label>
            <Switch id="retro-share-value" checked={showValue} onCheckedChange={setShowValue} />
          </div>}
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

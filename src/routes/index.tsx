import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "CRM United | Gestão Comercial United Idiomas" },
    { name: "description", content: "Acesso à gestão comercial, produção e resultados da equipe United Idiomas." },
    { property: "og:title", content: "CRM United | Gestão Comercial United Idiomas" },
    { property: "og:description", content: "Gestão comercial e resultados da equipe United Idiomas." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Index,
});

function Index() {
  const { session, loading } = useAuth();
  if (loading) return <div className="flex min-h-screen items-center justify-center bg-background"><div className="text-muted-foreground">Carregando…</div></div>;
  return <Navigate to={session ? "/dashboard" : "/auth"} replace />;
}

import { createFileRoute } from "@tanstack/react-router";
import { parseThreecWebhook, readThreecBody, verifyThreecSecret } from "@/lib/threec-webhook";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

export const Route = createFileRoute("/api/public/3cplus-webhook")({
  server: { handlers: {
    POST: async ({ request }) => {
      const secret = process.env["THREEC_WEBHOOK_SECRET"];
      if (!secret || secret.length < 32) return json({ ok: false, error: "not_configured" }, 503);
      // 3C's visible form has only a URL. Prefer a header when supported;
      // a query credential is supported for that form, and is never logged here.
      const provided = request.headers.get("x-3cplus-secret") ?? new URL(request.url).searchParams.get("secret");
      if (!(await verifyThreecSecret(secret, provided))) return json({ ok: false, error: "unauthorized" }, 401);
      const raw = await readThreecBody(request);
      if (raw === null) return json({ ok: false, error: "payload_too_large" }, 413);
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
      const parsed = parseThreecWebhook(body);
      if ("error" in parsed) return json({ ok: false, error: parsed.error }, 422);
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("ingest_threec_call", { _call: parsed.call });
        if (error) return json({ ok: false, error: "processing_failed" }, 500);
        // No student details, phone, seller name or recording URL in public replies.
        return json({ ok: true, status: data });
      } catch { return json({ ok: false, error: "processing_failed" }, 500); }
    },
  } },
});
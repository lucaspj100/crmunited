import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Opt-in integration suite: use ONLY a temporary test seller with admin role.
// Never log the service credential. Unit tests do not need these variables.
const sellerId = process.env["THREEC_TEST_SELLER_ID"];
const enabled = Boolean(sellerId && process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
describe.skipIf(!enabled)("3C database integration with temporary account", () => {
  let db: SupabaseClient;
  let signed: SupabaseClient;
  let contactId: string, leadId: string;
  const prefix = `threec-test-${crypto.randomUUID()}`;
  const agentId = `${prefix}-agent`;
  const phone = "5541990000001";
  const calls: string[] = [];
  let beforeLead: unknown;
  let baselineCalls = 0, baselineAnswered = 0;
  const summary = async () => {
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const r = await signed.rpc("productivity_summary", { _start: day, _end: day, _vendedor_id: sellerId, _team_id: null });
    if (r.error) throw new Error(r.error.code);
    const row = Array.isArray(r.data) ? r.data.find((v: { vendedor_id: string }) => v.vendedor_id === sellerId) : null;
    if (!row) throw new Error("Seller absent from productivity summary");
    return row;
  };
  const call = (id: string, agent: string | null = agentId) => ({ external_id: id, agent_id: agent, agent_name: "Temporary test", phone, called_at: new Date().toISOString(), attended: true, duration_seconds: 150, recording_url: "https://example.com/recording", result: "Atendeu", note: null });
  const ingest = async (id: string, agent: string | null = agentId) => {
    if (!calls.includes(id)) calls.push(id);
    const r = await db.rpc("ingest_threec_call", { _call: call(id, agent) });
    if (r.error) throw new Error(r.error.code);
    return r.data;
  };
  beforeAll(async () => {
    const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!url || !key || !sellerId) throw new Error("Temporary test account required");
    db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const user = await db.auth.admin.getUserById(sellerId);
    const email = user.data.user?.email;
    if (!email?.startsWith("agent-test+")) throw new Error("Only a temporary test account is allowed");
    const login = await db.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = login.data.properties?.hashed_token;
    if (login.error || !tokenHash) throw new Error("Test session unavailable");
    signed = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const session = await signed.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    if (session.error) throw new Error("Test session unavailable");
    const roles = await db.from("user_roles").select("role").eq("user_id", sellerId);
    if (roles.error || !roles.data?.some(r => r.role === "vendedor") || !roles.data.some(r => r.role === "admin")) throw new Error("Test account must have seller/admin roles");
    const c = await db.from("prospect_contacts").insert({ nome: prefix, telefone_normalizado: phone, vendedor_responsavel_id: sellerId }).select("id").single();
    if (c.error) throw new Error(c.error.code);
    contactId = c.data.id;
    const l = await db.from("leads").insert({ name: prefix, phone: `+${phone}`, owner_id: sellerId, status: "perdido" }).select("*").single();
    if (l.error) throw new Error(l.error.code);
    leadId = l.data.id; beforeLead = l.data;
    const link = await db.from("threec_agent_links").insert({ agent_id: agentId, seller_id: sellerId });
    if (link.error) throw new Error(link.error.code);
    const baseline = await summary();
    baselineCalls = baseline.ligacoes_feitas; baselineAnswered = baseline.ligacoes_atendidas;
  });
  afterAll(async () => {
    if (!db) return;
    const results = [];
    if (calls.length) results.push(await db.from("threec_call_events").delete().in("external_id", calls));
    results.push(await db.from("threec_agent_links").delete().in("agent_id", [agentId, `${prefix}-unknown`]));
    if (contactId) results.push(await db.from("prospect_contacts").delete().eq("id", contactId));
    if (leadId) results.push(await db.from("leads").delete().eq("id", leadId));
    if (results.some(r => r.error)) throw new Error("Test fixture cleanup failed");
  });
  it("attributes history to exactly the mapped seller, retaining duration and original lead", async () => {
    const id = `${prefix}-mapped`;
    expect(await ingest(id)).toBe("processed");
    const event = await db.from("threec_call_events").select("*").eq("external_id", id).single();
    if (!event.data) throw new Error("Call missing");
    expect(event.data).toMatchObject({ seller_id: sellerId, prospect_contact_id: contactId, lead_id: leadId, duration_seconds: 150, status: "processed" });
    const attempts = await db.from("prospect_attempts").select("vendedor_id, prospect_contact_id, atendida").eq("id", event.data.id);
    expect(attempts.data).toEqual([{ vendedor_id: sellerId, prospect_contact_id: contactId, atendida: true }]);
    const history = await db.from("lead_events").select("metadata, user_id").eq("lead_id", leadId).contains("metadata", { external_id: id });
    expect(history.data).toHaveLength(1);
    expect(history.data?.[0]).toMatchObject({ user_id: sellerId, metadata: { duration_seconds: 150, recording_url: "https://example.com/recording" } });
    const lead = await db.from("leads").select("*").eq("id", leadId).single();
    expect(lead.data).toEqual(beforeLead);
  });
  it("makes concurrent retries idempotent without losing history", async () => {
    const id = `${prefix}-concurrent`;
    const results = await Promise.all(Array.from({ length: 4 }, () => ingest(id)));
    expect(results.filter(r => r === "processed")).toHaveLength(1);
    expect(results.filter(r => r === "duplicate")).toHaveLength(3);
    const events = await db.from("threec_call_events").select("id").eq("external_id", id);
    expect(events.data).toHaveLength(1);
    const eventId = events.data?.[0]?.id;
    if (!eventId) throw new Error("Call missing");
    expect((await db.from("prospect_attempts").select("id").eq("id", eventId)).data).toHaveLength(1);
    expect((await db.from("lead_events").select("id").eq("lead_id", leadId).contains("metadata", { external_id: id })).data).toHaveLength(1);
  });
  it("keeps unknown agents pending with zero attributed history", async () => {
    const id = `${prefix}-pending`;
    expect(await ingest(id, `${prefix}-unknown`)).toBe("pending_agent");
    const event = await db.from("threec_call_events").select("id, seller_id").eq("external_id", id).single();
    if (!event.data) throw new Error("Call missing");
    expect(event.data?.seller_id).toBeNull();
    expect((await db.from("prospect_attempts").select("id").eq("id", event.data.id)).data).toHaveLength(0);
  });
  it("does not attribute calls with no agent", async () => {
    const id = `${prefix}-agentless`;
    expect(await ingest(id, null)).toBe("no_agent");
    expect((await db.from("threec_call_events").select("seller_id, status").eq("external_id", id).single()).data).toEqual({ seller_id: null, status: "no_agent" });
  });
  it("counts mapped external calls once, including calls without an existing contact", async () => {
    const id = `${prefix}-external-only`;
    calls.push(id);
    const insert = await db.rpc("ingest_threec_call", { _call: { ...call(id), phone: "5541990000003" } });
    expect(insert.error).toBeNull();
    expect(insert.data).toBe("processed");
    const event = await db.from("threec_call_events").select("prospect_contact_id, lead_id").eq("external_id", id).single();
    expect(event.data).toEqual({ prospect_contact_id: null, lead_id: null });
    const totals = await summary();
    expect(totals.ligacoes_feitas - baselineCalls).toBe(3);
    expect(totals.ligacoes_atendidas - baselineAnswered).toBe(3);
  });
  it("enforces seller-only reads and refuses seller mapping, ingestion and reprocessing", async () => {
    const remove = await db.from("user_roles").delete().eq("user_id", sellerId).eq("role", "admin");
    if (remove.error) throw new Error(remove.error.code);
    try {
      expect((await signed.from("threec_call_events").select("external_id").eq("external_id", `${prefix}-mapped`)).data).toHaveLength(1);
      expect((await signed.from("threec_call_events").select("external_id").eq("external_id", `${prefix}-pending`)).data).toHaveLength(0);
      expect((await signed.from("threec_agent_links").insert({ agent_id: `${prefix}-forbidden`, seller_id: sellerId })).error).not.toBeNull();
      const event = await db.from("threec_call_events").select("id").eq("external_id", `${prefix}-mapped`).single();
      if (!event.data) throw new Error("Call missing");
      const process = await signed.rpc("process_threec_call", { _id: event.data.id });
      expect(process.error?.message).toBe("forbidden");
      expect((await signed.rpc("ingest_threec_call", { _call: call(`${prefix}-forbidden-ingest`) })).error).not.toBeNull();
    } finally {
      const restore = await db.from("user_roles").insert({ user_id: sellerId, role: "admin" });
      if (restore.error) throw new Error(restore.error.code);
    }
  });
});
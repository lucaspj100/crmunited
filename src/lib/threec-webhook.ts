import { z } from "zod";
import { normalizePhone } from "@/lib/phone";

const identifier = z.union([z.string().trim().min(1).max(200), z.number().int().nonnegative()]).transform(String);
const duration = z.union([z.number().nonnegative().max(86400), z.string().regex(/^\d{1,2}:\d{2}:\d{2}$/)]);
const agent = z.object({ id: identifier.optional(), name: z.string().max(200).optional() });
const callSchema = z.object({
  id: identifier.optional(), sid: z.string().trim().max(200).nullish(),
  agent_id: identifier.nullish(), agent: z.union([agent, z.string().max(200)]).nullish(),
  number: z.union([z.string().max(40), z.number().int().nonnegative()]),
  call_date_rfc3339: z.string().datetime({ offset: true }).optional(),
  call_date: z.string().max(40).optional(),
  has_agent: z.boolean().optional(),
  speaking_with_agent_time: duration.nullish(),
  recording: z.string().max(2048).nullish(),
  readable_status_text: z.string().max(200).nullish(),
  qualification: z.union([z.string().max(200), z.object({ name: z.string().max(200) })]).nullish(),
  qualification_note: z.string().max(4000).nullish(),
});

export type ThreecCall = {
  external_id: string; agent_id: string | null; agent_name: string | null;
  phone: string; called_at: string; attended: boolean | null;
  duration_seconds: number | null; recording_url: string | null;
  result: string | null; note: string | null;
};

export function secondsOf(value: z.infer<typeof duration> | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === "number") return value;
  const [h = 0, m = 0, s = 0] = value.split(":").map(Number);
  if (m > 59 || s > 59) return null;
  const total = h * 3600 + m * 60 + s;
  return total <= 86400 ? total : null;
}

/** Only documented call-history fields; names never authorize seller attribution. */
export function parseThreecWebhook(input: unknown): { call: ThreecCall } | { error: string } {
  const envelope = z.object({ event: z.string().max(100).optional(), data: z.unknown().optional() }).passthrough().safeParse(input);
  if (!envelope.success) return { error: "invalid_payload" };
  if (envelope.data.event && envelope.data.event !== "call-history-was-created") return { error: "unsupported_event" };
  const data = envelope.data.data ?? input;
  const nested = z.object({ callHistory: z.unknown() }).safeParse(data);
  const parsed = callSchema.safeParse(nested.success && nested.data.callHistory != null ? nested.data.callHistory : data);
  if (!parsed.success) return { error: "invalid_call_history" };
  const c = parsed.data;
  const externalId = c.id ?? c.sid;
  if (!externalId || externalId === "-") return { error: "missing_call_id" };
  const phone = normalizePhone(String(c.number));
  if (!phone.valid || !phone.normalized) return { error: "invalid_phone" };
  // 3C's unzoned export dates use Brazil time; never inherit the server timezone.
  const date = c.call_date_rfc3339 ?? (c.call_date && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(c.call_date) ? c.call_date.replace(" ", "T") + "-03:00" : null);
  if (!date || Number.isNaN(Date.parse(date))) return { error: "invalid_call_date" };
  let recording: string | null = null;
  if (c.recording && c.recording !== "-") {
    try {
      const url = new URL(c.recording);
      if (url.protocol !== "https:" || url.username || url.password) return { error: "invalid_recording_url" };
      recording = url.href;
    } catch { return { error: "invalid_recording_url" }; }
  }
  const agentObject = typeof c.agent === "object" && c.agent ? c.agent : null;
  const agentId = c.agent_id ?? agentObject?.id ?? null;
  return { call: {
    external_id: externalId, agent_id: agentId === "0" ? null : agentId,
    agent_name: agentObject?.name ?? (typeof c.agent === "string" ? c.agent : null),
    phone: phone.normalized, called_at: new Date(date).toISOString(),
    attended: c.has_agent ?? null, duration_seconds: secondsOf(c.speaking_with_agent_time),
    recording_url: recording,
    result: typeof c.qualification === "object" && c.qualification ? c.qualification.name : c.qualification ?? c.readable_status_text ?? null,
    note: c.qualification_note ?? null,
  } };
}

export async function verifyThreecSecret(expected: string | undefined, provided: string | null): Promise<boolean> {
  // No default credential. The illustrative value previously mentioned is explicitly invalid.
  if (!expected || expected.length < 32 || expected === "crm_3cplus_2026" || !provided || provided.length > 256) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([expected, provided].map(v => crypto.subtle.digest("SHA-256", encoder.encode(v))));
  const left = new Uint8Array(a), right = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return difference === 0;
}

export async function readThreecBody(request: Request): Promise<string | null> {
  const max = 32 * 1024;
  if (Number(request.headers.get("content-length")) > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let total = 0, text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
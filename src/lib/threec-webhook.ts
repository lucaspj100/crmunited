import { normalizePhone } from "@/lib/phone";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t !== "-" ? t.slice(0, max) : null;
};

export type ThreecCall = {
  external_id: string; agent_id: string | null; agent_name: string | null;
  phone: string; called_at: string; attended: boolean | null;
  duration_seconds: number | null; recording_url: string | null;
  result: string | null; note: string | null;
};

/** Seconds from a number, a numeric string, MM:SS or HH:MM:SS; anything else is unknown, not an error. */
export function secondsOf(value: unknown): number | null {
  if (value == null || value === "") return null;
  let total: number;
  if (typeof value === "number") total = value;
  else if (typeof value !== "string") return null;
  else if (/^\d+(\.\d+)?$/.test(value.trim())) total = Number(value);
  else {
    const m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/.exec(value.trim());
    if (!m) return null;
    const [h, min, s] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
    if (min > 59 || s > 59) return null;
    total = h * 3600 + min * 60 + s;
  }
  return Number.isFinite(total) && total >= 0 && total <= 86400 ? Math.round(total) : null;
}

/** Brazilian number as 55+DDD+number, tolerating a trunk zero and a two-digit carrier code. */
export function threecPhone(value: unknown): string | null {
  const raw = text(value, 40);
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "").replace(/^00/, "");
  const tries = [digits];
  if (digits.startsWith("0")) tries.push(digits.slice(1), digits.slice(3));
  for (const t of tries) {
    const p = normalizePhone(t);
    if (p.valid && p.normalized) return p.normalized;
  }
  return null;
}

function dateOf(value: unknown): string | null {
  if (typeof value === "number" && value > 0) {
    const d = new Date(value < 1e11 ? value * 1000 : value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const raw = text(value, 60);
  if (!raw) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(raw);
  if (!m) return null;
  const time = (m[2] ?? "").length === 5 ? `${m[2]}:00` : m[2];
  // 3C's unzoned dates use Brazil time; never inherit the server timezone.
  const d = new Date(`${m[1]}T${time}${(m[3] ?? "").slice(0, 4)}${m[4] ?? "-03:00"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const boolOf = (v: unknown): boolean | null =>
  typeof v === "boolean" ? v : v === 1 || v === "1" || v === "true" ? true : v === 0 || v === "0" || v === "false" ? false : null;

/** The call object, wherever 3C nests it (data.callHistory, callHistory, payload, or the body itself). */
function findCall(input: unknown): Obj | null {
  let level: Obj[] = isObj(input) ? [input] : [];
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const hit = level.find(o => "number" in o && ("call_date" in o || "call_date_rfc3339" in o || "agent" in o || "sid" in o || "_id" in o || "id" in o));
    if (hit) return hit;
    level = level.flatMap(o => Object.entries(o).filter(([k]) => k !== "mailing_data").map(([, v]) => v).filter(isObj));
  }
  return null;
}

/** Shape of a rejected payload for the server log: field names and value kinds, never values. */
export function describeShape(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return `array(${value.length})`;
  if (isObj(value)) return depth >= 3 ? "object" : Object.fromEntries(Object.entries(value).slice(0, 80).map(([k, v]) => [k.slice(0, 60), describeShape(v, depth + 1)]));
  if (typeof value === "string") return `string(${value.length}):${value.slice(0, 40).replace(/[a-z]/gi, "a").replace(/\d/g, "9")}`;
  return value === null ? "null" : typeof value;
}

/**
 * Tolerant reader for 3C call history: only the call ID and a Brazilian phone are required.
 * Names never authorize seller attribution; optional fields that are malformed become unknown.
 */
export function parseThreecWebhook(input: unknown, now: Date = new Date()): { call: ThreecCall } | { error: string } {
  if (!isObj(input)) return { error: "invalid_payload" };
  const event = text(input["event"], 100);
  if (event && !/history/i.test(event)) return { error: "unsupported_event" };
  const c = findCall(input);
  if (!c) return { error: "invalid_call_history" };
  const externalId = [c["id"], c["_id"], c["telephony_id"], c["sid"]].map(v => text(v, 200)).find(Boolean);
  if (!externalId) return { error: "missing_call_id" };
  const mailing = isObj(c["mailing_data"]) ? c["mailing_data"] : {};
  const phone = threecPhone(c["number"]) ?? threecPhone(mailing["phone"]);
  if (!phone) return { error: "invalid_phone" };
  // The event is sent at hang-up, so the receipt time stands in for an unreadable call date.
  const calledAt = dateOf(c["call_date_rfc3339"]) ?? dateOf(c["call_date"]) ?? now.toISOString();
  let recording: string | null = null;
  const link = text(c["recording"], 2048);
  if (link) {
    try {
      const url = new URL(link);
      if (url.protocol === "https:" && !url.username && !url.password) recording = url.href;
    } catch { /* not a link: keep the call, drop the recording */ }
  }
  const agent = isObj(c["agent"]) ? c["agent"] : null;
  const agentId = text(c["agent_id"], 200) ?? text(agent?.["id"], 200);
  const qualification = isObj(c["qualification"]) ? c["qualification"]["name"] : c["qualification"];
  const duration = secondsOf(c["speaking_with_agent_time"]) ?? secondsOf(c["speaking_time"]);
  return { call: {
    external_id: externalId, agent_id: agentId === "0" ? null : agentId,
    agent_name: text(agent ? agent["name"] : c["agent"], 200),
    phone, called_at: calledAt,
    attended: boolOf(c["has_agent"]) ?? (duration != null && duration > 0 ? true : null),
    duration_seconds: duration, recording_url: recording,
    result: text(qualification, 200) ?? text(c["readable_status_text"], 200),
    note: text(c["qualification_note"], 4000),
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

/** 3C sends the whole call record, mailing data included. */
export const THREEC_MAX_BODY = 256 * 1024;

export async function readThreecBody(request: Request): Promise<string | null> {
  const max = THREEC_MAX_BODY;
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
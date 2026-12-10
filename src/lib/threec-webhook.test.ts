import { describe, expect, it } from "vitest";
import { parseThreecWebhook, readThreecBody, secondsOf, verifyThreecSecret } from "./threec-webhook";

const call = { id: "call-123", agent_id: 42, agent: "Enzo", number: "41988887777", call_date_rfc3339: "2026-12-10T17:00:00-03:00", has_agent: true, speaking_with_agent_time: "00:02:30", recording: "https://example.com/recording" };
describe("3C Plus history", () => {
  it("normalizes call history, vendor ID, duration and Brazil time", () => {
    expect(parseThreecWebhook({ event: "call-history-was-created", data: { callHistory: call } })).toMatchObject({ call: { external_id: "call-123", agent_id: "42", phone: "5541988887777", called_at: "2026-12-10T20:00:00.000Z", attended: true, duration_seconds: 150 } });
  });
  it("never turns an agent name into an authorized seller ID", () => {
    expect(parseThreecWebhook({ ...call, agent_id: undefined })).toMatchObject({ call: { agent_id: null, agent_name: "Enzo" } });
  });
  it("preserves an unanswered call without crowning an agent", () => {
    expect(parseThreecWebhook({ ...call, agent_id: 0, has_agent: false })).toMatchObject({ call: { agent_id: null, attended: false } });
  });
  it("requires a stable call ID for retries", () => {
    expect(parseThreecWebhook({ ...call, id: undefined })).toEqual({ error: "missing_call_id" });
  });
  it("rejects call-connected events instead of double counting", () => {
    expect(parseThreecWebhook({ event: "call-was-connected", data: { callHistory: call } })).toEqual({ error: "unsupported_event" });
  });
  it("rejects unsafe recording links", () => {
    expect(parseThreecWebhook({ ...call, recording: "javascript:alert(1)" })).toEqual({ error: "invalid_recording_url" });
  });
  it("rejects bad phones and absent dates", () => {
    expect(parseThreecWebhook({ ...call, number: "123" })).toEqual({ error: "invalid_phone" });
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: undefined })).toEqual({ error: "invalid_call_date" });
  });
  it("explicitly handles unzoned Brazil dates", () => {
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: undefined, call_date: "2026-12-10 17:00:00" })).toMatchObject({ call: { called_at: "2026-12-10T20:00:00.000Z" } });
  });
  it("bounds duration", () => { expect(secondsOf("00:99:00")).toBeNull(); expect(secondsOf(0)).toBe(0); });
  it("requires a real configured shared secret", async () => {
    const key = "a".repeat(64);
    expect(await verifyThreecSecret(undefined, key)).toBe(false);
    expect(await verifyThreecSecret("crm_3cplus_2026", "crm_3cplus_2026")).toBe(false);
    expect(await verifyThreecSecret(key, "b".repeat(64))).toBe(false);
    expect(await verifyThreecSecret(key, key)).toBe(true);
  });
  it("bounds streamed request bodies", async () => {
    expect(await readThreecBody(new Request("https://example.com", { method: "POST", body: "x".repeat(32769) }))).toBeNull();
  });
});
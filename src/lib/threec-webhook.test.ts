import { describe, expect, it } from "vitest";
import { describeShape, parseThreecWebhook, readThreecBody, secondsOf, THREEC_MAX_BODY, threecPhone, verifyThreecSecret } from "./threec-webhook";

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
  it("keeps the call but never stores an unsafe or empty recording link", () => {
    for (const recording of ["javascript:alert(1)", "http://example.com/a.mp3", "", false, null])
      expect(parseThreecWebhook({ ...call, recording })).toMatchObject({ call: { external_id: "call-123", recording_url: null } });
  });
  it("rejects phones that are not Brazilian numbers", () => {
    expect(parseThreecWebhook({ ...call, number: "123" })).toEqual({ error: "invalid_phone" });
  });
  it("accepts trunk zero, carrier code and country code on the dialed number", () => {
    for (const n of ["31982666271", "5531982666271", "+55 (31) 98266-6271", "031982666271", "01531982666271", 31982666271])
      expect(threecPhone(n)).toBe("5531982666271");
  });
  it("uses the receipt time when the call date is absent or unreadable", () => {
    const now = new Date("2026-12-10T20:59:56.000Z");
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: undefined }, now)).toMatchObject({ call: { called_at: now.toISOString() } });
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: "ontem" }, now)).toMatchObject({ call: { called_at: now.toISOString() } });
  });
  it("reads UTC and epoch call dates", () => {
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: undefined, call_date: "2026-12-10T20:59:56.000000Z" })).toMatchObject({ call: { called_at: "2026-12-10T20:59:56.000Z" } });
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: undefined, call_date: 1796936396 })).toMatchObject({ call: { called_at: "2026-12-10T20:59:56.000Z" } });
  });
  it("accepts a quick manual test call with empty optional fields", () => {
    const quick = { callHistory: { _id: "65f0c0ffee", number: "5531982666271", call_date: "2026-12-10T20:59:56.000000Z", agent: { id: 7, name: "Lucas" }, qualification: { id: null, name: null }, qualification_note: null, recording: "", recorded: false, speaking_time: 0, speaking_with_agent_time: 0, has_agent: 1, mailing_data: { phone: "31982666271", data: [] }, campaign: { id: 1, name: "Manual" } } };
    expect(parseThreecWebhook(quick)).toEqual({ call: { external_id: "65f0c0ffee", agent_id: "7", agent_name: "Lucas", phone: "5531982666271", called_at: "2026-12-10T20:59:56.000Z", attended: true, duration_seconds: 0, recording_url: null, result: null, note: null } });
  });
  it("finds the call under other envelopes", () => {
    expect(parseThreecWebhook({ payload: { callHistory: call } })).toMatchObject({ call: { external_id: "call-123" } });
    expect(parseThreecWebhook({ "call-history-was-created": { callHistory: call } })).toMatchObject({ call: { external_id: "call-123" } });
    expect(parseThreecWebhook({ event: "call-history-was-created", data: {} })).toEqual({ error: "invalid_call_history" });
  });
  it("logs the shape of a rejected payload without its values", () => {
    const shape = JSON.stringify(describeShape({ callHistory: { number: "31982666271", agent: { name: "Lucas Pinheiro" }, list: [1, 2] } }));
    expect(shape).not.toContain("31982666271");
    expect(shape).not.toContain("Lucas");
    expect(shape).toContain("string(11):99999999999");
  });
  it("explicitly handles unzoned Brazil dates", () => {
    expect(parseThreecWebhook({ ...call, call_date_rfc3339: undefined, call_date: "2026-12-10 17:00:00" })).toMatchObject({ call: { called_at: "2026-12-10T20:00:00.000Z" } });
  });
  it("bounds duration", () => { expect(secondsOf("00:99:00")).toBeNull(); expect(secondsOf(0)).toBe(0); expect(secondsOf("02:30")).toBe(150); expect(secondsOf("12")).toBe(12); expect(secondsOf(90000)).toBeNull(); });
  it("requires a real configured shared secret", async () => {
    const key = "a".repeat(64);
    expect(await verifyThreecSecret(undefined, key)).toBe(false);
    expect(await verifyThreecSecret("crm_3cplus_2026", "crm_3cplus_2026")).toBe(false);
    expect(await verifyThreecSecret(key, "b".repeat(64))).toBe(false);
    expect(await verifyThreecSecret(key, key)).toBe(true);
  });
  it("bounds streamed request bodies", async () => {
    expect(await readThreecBody(new Request("https://example.com", { method: "POST", body: "x".repeat(THREEC_MAX_BODY + 1) }))).toBeNull();
  });
});
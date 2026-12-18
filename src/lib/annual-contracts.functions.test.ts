import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductivityRow } from "./productivity";

const mocks = vi.hoisted(() => ({ adminFrom: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.adminFrom } }));
import { readAnnualContractSellers, curatedContractValue } from "./annual-contracts.server";

type Ranking = { sellerId: string; value: number }[];
type Handler = (args: { data: { year: number; half: 1 | 2; teamId: string | null }; context: { userId: string; supabase: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> } } }) => Promise<{ largest: Ranking; totals: Ranking; largestWithoutManager: Ranking; totalsWithoutManager: Ranking }>;
const handler = readAnnualContractSellers as unknown as Handler;
function context(roles: string[], rows: Partial<ProductivityRow>[] = []) {
  return { userId: "caller", supabase: {
    from: vi.fn(() => ({ select: () => ({ eq: () => Promise.resolve({ data: roles.map((role) => ({ role })), error: null }) }) })),
    rpc: vi.fn().mockResolvedValue({ data: rows, error: null }),
  } };
}
describe("leitura de contratos da equipe", () => {
  beforeEach(() => vi.clearAllMocks());
  it("usa material de R$ 1.668 confirmado por Lucas para Thayna sem mudar a origem", () => {
    const lead = { id: "dae9225f-2038-4492-a53f-223257c73670", enrollment_value: 299, monthly_fee: 228, material_value: 166800 };
    expect(curatedContractValue(lead)).toBe(6071);
    expect(lead.material_value).toBe(166800);
    expect(curatedContractValue({ ...lead, material_value: 1668 })).toBe(6071);
    expect(curatedContractValue({ ...lead, material_value: 1700 })).toBeNull();
  });
  it("usa mensalidade de R$ 248 confirmada por Lucas para Elaine sem mudar a origem", () => {
    const lead = { id: "8cc19d16-928e-46d3-8813-190d1c8a4233", enrollment_value: 299, monthly_fee: 1248, material_value: 1501 };
    expect(curatedContractValue(lead)).toBe(6264);
    expect(lead.monthly_fee).toBe(1248);
    expect(curatedContractValue({ ...lead, monthly_fee: 248 })).toBe(6264);
    expect(curatedContractValue({ ...lead, monthly_fee: 300 })).toBeNull();
    expect(curatedContractValue({ ...lead, id: "other" })).toBe(24264);
  });
  it("recusa contas sem papel autorizado antes de acessar contratos", async () => {
    await expect(handler({ data: { year: 2026, half: 2, teamId: null }, context: context([]) })).rejects.toThrow("Acesso não autorizado");
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("não consulta contratos quando a equipe autorizada está vazia", async () => {
    expect(await handler({ data: { year: 2026, half: 2, teamId: null }, context: context(["vendedor"]) })).toEqual({ largest: [], totals: [], largestWithoutManager: [], totalsWithoutManager: [] });
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("soma todos os contratos corrigidos de cada vendedor, separadamente do maior contrato", async () => {
    const ctx = context(["vendedor"], [{ vendedor_id: "seller-a", nome: "Vendedor A" }, { vendedor_id: "seller-b", nome: "Vendedor B" }]);
    const query = { select: vi.fn(), eq: vi.fn(), gte: vi.fn(), lte: vi.fn(), in: vi.fn(), order: vi.fn(), range: vi.fn() };
    for (const key of ["select", "eq", "gte", "lte", "in", "order"] as const) query[key].mockReturnValue(query);
    query.range.mockResolvedValue({ error: null, data: [
      { id: "dae9225f-2038-4492-a53f-223257c73670", owner_id: "seller-a", enrollment_value: 299, monthly_fee: 228, material_value: 166800 },
      { id: "8cc19d16-928e-46d3-8813-190d1c8a4233", owner_id: "seller-b", enrollment_value: 299, monthly_fee: 1248, material_value: 1501 },
      { id: "student-1", owner_id: "seller-a", enrollment_value: 299, monthly_fee: 228, material_value: 1428 },
      { id: "student-2", owner_id: "seller-a", enrollment_value: 0, monthly_fee: 100, material_value: 0 },
      { id: "student-3", owner_id: "seller-b", enrollment_value: 0, monthly_fee: 200, material_value: 0 },
      { id: "incomplete", owner_id: "seller-a", enrollment_value: 299, monthly_fee: null, material_value: 1668 },
    ] });
    mocks.adminFrom.mockReturnValue(query);
    const teamId = "11111111-1111-4111-8111-111111111111";
    expect(await handler({ data: { year: 2026, half: 2, teamId }, context: ctx })).toEqual({
      largest: [{ sellerId: "seller-b", value: 6264 }, { sellerId: "seller-a", value: 6071 }],
      totals: [{ sellerId: "seller-a", value: 13702 }, { sellerId: "seller-b", value: 9864 }],
      largestWithoutManager: [{ sellerId: "seller-b", value: 6264 }, { sellerId: "seller-a", value: 6071 }],
      totalsWithoutManager: [{ sellerId: "seller-a", value: 13702 }, { sellerId: "seller-b", value: 9864 }],
    });
    expect(ctx.supabase.rpc).toHaveBeenCalledWith("productivity_summary", expect.objectContaining({ _team_id: teamId }));
    expect(query.in).toHaveBeenCalledWith("owner_id", ["seller-a", "seller-b"]);
    expect(query.gte).toHaveBeenCalledWith("enrollment_date", "2026-06-01");
  });
  it("sem gestor, Lucas sai dos rankings de contratos e o próximo vendedor sobe", async () => {
    const lucas = "aab32cad-308f-4092-8c27-a54690fa8708";
    const ctx = context(["vendedor"], [{ vendedor_id: lucas, nome: "Lucas Pinheiro da Silva" }, { vendedor_id: "seller-b", nome: "Vendedor B" }]);
    const query = { select: vi.fn(), eq: vi.fn(), gte: vi.fn(), lte: vi.fn(), in: vi.fn(), order: vi.fn(), range: vi.fn() };
    for (const key of ["select", "eq", "gte", "lte", "in", "order"] as const) query[key].mockReturnValue(query);
    query.range.mockResolvedValue({ error: null, data: [
      { id: "s1", owner_id: lucas, enrollment_value: 0, monthly_fee: 500, material_value: 0 },
      { id: "s2", owner_id: "seller-b", enrollment_value: 0, monthly_fee: 100, material_value: 0 },
    ] });
    mocks.adminFrom.mockReturnValue(query);
    const result = await handler({ data: { year: 2026, half: 2, teamId: null }, context: ctx });
    expect(result.largest.map((r) => r.sellerId)).toEqual([lucas, "seller-b"]);
    expect(result.largestWithoutManager).toEqual([{ sellerId: "seller-b", value: 1800 }]);
    expect(result.totalsWithoutManager).toEqual([{ sellerId: "seller-b", value: 1800 }]);
  });
});
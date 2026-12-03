import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductivityRow } from "./productivity";

const mocks = vi.hoisted(() => ({ adminFrom: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.adminFrom } }));
import { readAnnualContractSellers } from "./annual-contracts.server";

type Handler = (args: { data: { year: number; teamId: string | null }; context: { userId: string; supabase: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> } } }) => Promise<{ sellerId: string; value: number }[]>;
const handler = readAnnualContractSellers as unknown as Handler;
function context(roles: string[], rows: Partial<ProductivityRow>[] = []) {
  return { userId: "caller", supabase: {
    from: vi.fn(() => ({ select: () => ({ eq: () => Promise.resolve({ data: roles.map((role) => ({ role })), error: null }) }) })),
    rpc: vi.fn().mockResolvedValue({ data: rows, error: null }),
  } };
}
describe("leitura de contratos da equipe", () => {
  beforeEach(() => vi.clearAllMocks());
  it("recusa contas sem papel autorizado antes de acessar contratos", async () => {
    await expect(handler({ data: { year: 2026, teamId: null }, context: context([]) })).rejects.toThrow("Acesso não autorizado");
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("não consulta contratos quando a equipe autorizada está vazia", async () => {
    expect(await handler({ data: { year: 2026, teamId: null }, context: context(["vendedor"]) })).toEqual([]);
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("retorna somente vendedor e maior estimativa, respeitando o escopo da equipe", async () => {
    const ctx = context(["vendedor"], [{ vendedor_id: "seller-a", nome: "Vendedor A" }, { vendedor_id: "seller-b", nome: "Vendedor B" }]);
    const query = { select: vi.fn(), eq: vi.fn(), gte: vi.fn(), lte: vi.fn(), in: vi.fn(), order: vi.fn(), range: vi.fn() };
    for (const key of ["select", "eq", "gte", "lte", "in", "order"] as const) query[key].mockReturnValue(query);
    query.range.mockResolvedValue({ error: null, data: [
      { id: "student-1", owner_id: "seller-a", enrollment_value: 299, monthly_fee: 228, material_value: 1428 },
      { id: "student-2", owner_id: "seller-a", enrollment_value: 0, monthly_fee: 100, material_value: 0 },
      { id: "student-3", owner_id: "seller-b", enrollment_value: 0, monthly_fee: 200, material_value: 0 },
    ] });
    mocks.adminFrom.mockReturnValue(query);
    const teamId = "11111111-1111-4111-8111-111111111111";
    expect(await handler({ data: { year: 2026, teamId }, context: ctx })).toEqual([{ sellerId: "seller-a", value: 5831 }, { sellerId: "seller-b", value: 3600 }]);
    expect(ctx.supabase.rpc).toHaveBeenCalledWith("productivity_summary", expect.objectContaining({ _team_id: teamId }));
    expect(query.in).toHaveBeenCalledWith("owner_id", ["seller-a", "seller-b"]);
  });
});
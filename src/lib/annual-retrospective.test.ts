import { describe, it, expect } from "vitest";
import { annualAwards, annualRows, retrospectiveEligible, semesterRange, semesterOptions, RETROSPECTIVE_MANAGER_IDS, estimatedContractValue, rankContractSellers, type MonthResult } from "./annual-retrospective";
import type { ProductivityRow } from "./productivity";
function row(id: string, matriculas: number, extra: Partial<ProductivityRow> = {}): ProductivityRow {
  return { vendedor_id: id, nome: id, email: "", avatar_url: null, leads_novos_atribuidos: 0, leads_trabalhados: 0, ligacoes_feitas: 0, ligacoes_atendidas: 0, interessados_gerados: 0, entrevistas_marcadas: 0, entrevistas_realizadas: 0, matriculas, perdidos: 0, whatsapps_checkout: 0, linkedins_checkout: 0, checkout_today_done: false, checkout_today_at: null, ...extra };
}
describe("retrospectiva anual", () => {
  it("classifica vendedores pelo maior contrato individual sem repetir o vendedor", () => {
    const contracts = [
      { id: "a1", seller: row("A", 3), value: 9340 },
      { id: "a2", seller: row("A", 3), value: 9288 },
      { id: "a3", seller: row("A", 3), value: 9196 },
      { id: "b1", seller: row("B", 1), value: 9300 },
      { id: "c1", seller: row("C", 1), value: 9000 },
      { id: "d1", seller: row("D", 1), value: 8000 },
    ];
    expect(rankContractSellers(contracts).map((c) => [c.seller.vendedor_id, c.value])).toEqual([["A", 9340], ["B", 9300], ["C", 9000]]);
  });
  it("preserva vendedores empatados nas três primeiras posições de contratos", () => {
    expect(rankContractSellers(["D", "C", "B", "A"].map((id) => ({ id, seller: row(id, 1), value: id === "A" || id === "B" ? 9340 : 9000 }))).map((c) => c.seller.vendedor_id)).toEqual(["A", "B", "C", "D"]);
  });
  it("exclui dos contratos vendedores fora das análises e valores inválidos", () => {
    expect(rankContractSellers([
      { id: "excluded", seller: row("Rodrigo Polizel", 1), value: 20000 },
      { id: "invalid", seller: row("A", 1), value: NaN },
      { id: "valid", seller: row("B", 1), value: 9340 },
    ]).map((c) => c.id)).toEqual(["valid"]);
  });
  it("estima contrato com matrícula + 18 mensalidades + material", () => {
    expect(estimatedContractValue({ enrollment_value: 299, monthly_fee: 228, material_value: 1428 })).toBe(5831);
  });
  it("não trata valores ausentes ou inválidos como zero", () => {
    expect(estimatedContractValue({ enrollment_value: 299, monthly_fee: null, material_value: 1428 })).toBeNull();
    expect(estimatedContractValue({ enrollment_value: 299, monthly_fee: -228, material_value: 1428 })).toBeNull();
  });
  it.each(["Ana C Moreira", "Pedro Burin Santana", "Marcela Borges Sagrado", "Rodrigo Polizel"])("exclui %s sem bloquear acesso", (name) => expect(retrospectiveEligible(name)).toBe(false));
  it("soma meses e preserva empates", () => {
    const data = [{ month: 10, rows: [row("A", 2), row("B", 3)] }, { month: 11, rows: [row("A", 4), row("B", 3)] }];
    expect(annualRows(data).map((r) => r.matriculas)).toEqual([6, 6]);
    expect(annualAwards(data, 11)[0]?.winners.map((r) => r.nome)).toEqual(["A", "B"]);
  });
  it("top 3 mantém ordem, valores e posições empatadas", () => {
    const awards = annualAwards([{ month: 11, rows: [row("D", 1), row("B", 8), row("A", 10), row("C", 8)] }], 11);
    expect(awards[0]?.ranking.map((r) => [r.row.nome, r.value, r.position])).toEqual([["A", 10, 1], ["B", 8, 2], ["C", 8, 2]]);
  });
  it("recorde mensal classifica cada vendedor pelo seu melhor mês", () => {
    const awards = annualAwards([{ month: 10, rows: [row("A", 10), row("B", 8)] }, { month: 11, rows: [row("A", 9), row("B", 12)] }], 11);
    expect(awards.find((a) => a.key === "record")?.ranking.map((r) => [r.row.nome, r.value])).toEqual([["B", 12], ["A", 10]]);
  });
  it("premia geração de interessados e não leads recebidos", () => {
    const awards = annualAwards([{ month: 11, rows: [row("A", 1, { leads_novos_atribuidos: 500, interessados_gerados: 2 }), row("B", 1, { interessados_gerados: 10 })] }], 11);
    expect(awards.find((a) => a.key === "interested")?.winners[0]?.nome).toBe("B");
  });
  it("conversão exige 20 entrevistas e não aceita razão acima de 100%", () => {
    const awards = annualAwards([{ month: 11, rows: [row("A", 19, { entrevistas_realizadas: 19 }), row("B", 10, { entrevistas_realizadas: 20 }), row("C", 25, { entrevistas_realizadas: 20 })] }], 11);
    expect(awards.find((a) => a.key === "conversion")?.value).toBe(50);
    expect(awards.find((a) => a.key === "conversion")?.winners[0]?.nome).toBe("B");
  });
  it("evolução usa seis meses completos e ignora mês em andamento", () => {
    const months: MonthResult[] = [1, 2, 3, 4, 5, 6, 7].map((month) => ({ month, rows: [row("A", month <= 3 ? 2 : month === 7 ? 100 : 4)] }));
    expect(annualAwards(months, 6).find((a) => a.key === "growth")?.value).toBe(100);
    expect(annualAwards(months.slice(0, 5), 5).find((a) => a.key === "growth")?.winners).toEqual([]);
  });
  it("não inventa crescimento com base zero nem coroas sem resultados", () => {
    expect(annualAwards([], 11).every((a) => a.winners.length === 0)).toBe(true);
  });
  it("2º semestre 2026 começa em junho, quando o trabalho começou, e vai até hoje", () => {
    expect(semesterRange({ year: 2026, half: 2 }, "2026-12-18")).toEqual({ start: "2026-06-01", end: "2026-12-18", months: [6, 7, 8, 9, 10, 11, 12] });
    expect(semesterRange({ year: 2026, half: 1 }, "2026-12-18")).toBeNull();
  });
  it("semestres seguintes seguem jan–jun e jul–dez", () => {
    expect(semesterRange({ year: 2027, half: 1 }, "2027-03-10")).toEqual({ start: "2027-01-01", end: "2027-03-10", months: [1, 2, 3] });
    expect(semesterOptions("2027-08-01").map((s) => `${s.half}/${s.year}`)).toEqual(["2/2027", "1/2027", "2/2026"]);
  });
  it("sem gestor, o Top 3 de vendas mostra os três melhores sem o Lucas", () => {
    const lucas = Array.from(RETROSPECTIVE_MANAGER_IDS)[0] ?? "";
    const months = [{ month: 11, rows: [row(lucas, 45), row("B", 38), row("C", 33), row("D", 20)] }];
    expect(annualAwards(months, 11)[0]?.ranking.map((r) => r.row.vendedor_id)).toEqual([lucas, "B", "C"]);
    expect(annualAwards(months, 11, RETROSPECTIVE_MANAGER_IDS)[0]?.ranking.map((r) => r.row.vendedor_id)).toEqual(["B", "C", "D"]);
  });
});

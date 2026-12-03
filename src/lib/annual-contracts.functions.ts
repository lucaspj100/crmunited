import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAnnualContractSellers } from "./annual-contracts.server";

export const getAnnualContractSellers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ year: z.number().int().min(2026).max(2100), teamId: z.string().uuid().nullable() }))
  .handler(readAnnualContractSellers);

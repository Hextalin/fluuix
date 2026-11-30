import type { NextRequest } from "next/server";
import { ApiError, json, readJson, respond } from "@/lib/server/http";
import { readOperativas } from "@/lib/server/fuji";
import { loadPolicy, savePolicy } from "@/lib/server/treasury-automation-service";
import { authorize } from "@/lib/server/wallet-session";
import { policyToJson, rowFromInput } from "@/lib/treasury-policy";

/** Política de tesorería del vault: qué operativas vigila el agente y cuáles pueden prestar. */
export function GET(request: NextRequest) {
  return respond(async () => {
    const access = await authorize(request);
    const [policy, operativas] = await Promise.all([loadPolicy(access.vault), readOperativas(access)]);
    return json({ policy: policyToJson(policy), operativas: operativas.map(({ id, nombre }) => ({ id, nombre })) });
  });
}

/** Crea o reemplaza la política de una operativa. Montos en formato argentino; tasa en % TNA. */
export function PUT(request: NextRequest) {
  return respond(async () => {
    const body = await readJson(request);
    const access = await authorize(request);
    let row;
    try {
      row = rowFromInput(body);
    } catch (error) {
      throw new ApiError(400, error instanceof Error ? error.message : "Revisá la política.");
    }
    const operativas = await readOperativas(access);
    if (!operativas.some(op => op.id === row.account_id)) throw new ApiError(400, "Elegí una operativa activa del vault.");
    const policy = await savePolicy(access.vault, row);
    return json({ policy: policyToJson(policy) });
  });
}

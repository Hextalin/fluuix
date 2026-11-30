import type { NextRequest } from "next/server";
import { json, readJson, respond } from "@/lib/server/http";
import { authorize } from "@/lib/server/wallet-session";
import { confirmOperation } from "@/lib/server/intercompany-service";
import { recordSettlementTime } from "@/lib/server/intercompany-db";
import { settlementMsFrom } from "@/lib/intercompany-api";

export function POST(request: NextRequest, context: RouteContext<"/api/intercompany/[id]/confirmacion">) {
  return respond(async () => {
    const [body, { id }] = await Promise.all([readJson(request), context.params]);
    const access = await authorize(request);
    const result = await confirmOperation(access, id, body.hash);
    // The browser measures the confirmation time (UI-03). Storing it is a bonus: it never fails the reconciliation.
    const settlementMs = settlementMsFrom(body.settlementMs);
    if (settlementMs !== null && result.operation.status === "confirmed") {
      await recordSettlementTime(access.vault, id, settlementMs).catch(error => console.error("Settlement time not stored", error instanceof Error ? error.name : "UnknownError"));
    }
    return json(result, result.pending ? 202 : 200);
  });
}

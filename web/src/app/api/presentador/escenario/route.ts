import type { NextRequest } from "next/server";
import { json, readJson, respond } from "@/lib/server/http";
import { prepareScenario, requirePresenter } from "@/lib/server/presenter-service";

// A few Fuji transactions, each waited for. Well under the Hobby limit with Fluid compute.
export const maxDuration = 120;

/** Stages the demo scenario with the automation wallet. Idempotent: it plans again from the chain. */
export function POST(request: NextRequest) {
  return respond(async () => {
    await readJson(request); // Same-origin and JSON checks as every other POST.
    return json(await prepareScenario(requirePresenter(request)));
  });
}

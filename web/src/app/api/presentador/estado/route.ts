import { connection, type NextRequest } from "next/server";
import { json, respond } from "@/lib/server/http";
import { presenterStatus, requirePresenter } from "@/lib/server/presenter-service";

/** Presenter checklist, current balances and the moves the scenario still needs (dry run). */
export function GET(request: NextRequest) {
  return respond(async () => {
    // Without this, a build without PRESENTER_SECRET prerenders the 404 and serves it forever.
    await connection();
    return json(await presenterStatus(requirePresenter(request)));
  });
}

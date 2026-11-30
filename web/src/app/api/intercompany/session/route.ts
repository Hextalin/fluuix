import type { NextRequest } from "next/server";
import { json, readJson, respond } from "@/lib/server/http";
import { readRoles } from "@/lib/server/fuji";
import { authorize, closeSession, startOrVerifySession } from "@/lib/server/wallet-session";

/** Current session for the app header: the wallet and its roles in the vault, or 401. */
export function GET(request: NextRequest) {
  return respond(async () => {
    const access = await authorize(request);
    return json({ wallet: access.wallet, roles: await readRoles(access.vault, access.wallet) });
  });
}

export function POST(request: NextRequest) {
  return respond(async () => {
    const body = await readJson(request);
    return body.disconnect === true ? closeSession(request) : startOrVerifySession(request, body);
  });
}

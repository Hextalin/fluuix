"use client";

import { useEffect, useState } from "react";
import { api, RequestError } from "@/lib/intercompany-client";
import type { AutomationRun } from "@/lib/treasury-automation";
import type { VaultEventRecord } from "@/lib/treasury-view";

export type EventsState =
  | { status: "loading" }
  | { status: "ready"; events: VaultEventRecord[]; warning?: string }
  | { status: "unavailable"; reason: string };

/**
 * Indexed vault events (`GET /api/intercompany/eventos`). Views that use them fall back to the
 * intercompany register when the indexer is missing (404) or its migration is not applied (503).
 */
/** `version` changes when the presenter asks to refresh (UI-06), so the history is read again. */
export function useVaultEvents(version = 0): EventsState {
  const [state, setState] = useState<EventsState>({ status: "loading" });
  useEffect(() => {
    let active = true;
    api<{ events: VaultEventRecord[]; sync?: { ok: boolean; error?: string } }>("/eventos").then(data => {
      if (active) setState({ status: "ready", events: data.events, warning: data.sync?.ok === false ? data.sync.error : undefined });
    }).catch(error => {
      if (!active) return;
      const reason = error instanceof RequestError && error.status === 404
        ? "El historial completo del vault llega con el indexador de eventos."
        : error instanceof Error ? error.message : "No se pudo leer el historial del vault.";
      setState({ status: "unavailable", reason });
    });
    return () => { active = false; };
  }, [version]);
  return state;
}

/** Latest agent runs, only when the automation is enabled for this vault. */
export function useAutomationRuns(enabled: boolean, version = 0): AutomationRun[] {
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetch("/api/intercompany/automatizacion", { cache: "no-store" })
      .then(response => response.ok ? response.json() as Promise<{ runs: AutomationRun[] }> : { runs: [] })
      .then(data => { if (active) setRuns(data.runs); })
      .catch(() => { /* The panel below shows its own errors. */ });
    return () => { active = false; };
  }, [enabled, version]);
  return runs;
}

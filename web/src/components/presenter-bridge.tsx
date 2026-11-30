"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { PENDING_AGENT_ORDER, PRESENTATION_FLAG, PRESENTATION_STEP, PRESENTER_CHANNEL, presenterScript, type PresenterMessage } from "@/lib/presenter";
import { RAIL_STORAGE_KEY } from "@/lib/treasury-rail";

function currentStep() {
  const value = Number(sessionStorage.getItem(PRESENTATION_STEP));
  return Number.isInteger(value) && value >= 0 && value < presenterScript.length ? value : null;
}

/**
 * Projected tab of the presenter mode (UI-06). It turns on with `?presentacion=1` (off with `=0`)
 * and stays on for the tab: bigger type, no disclaimer banner, keyboard shortcuts and remote control
 * from /presentador through a BroadcastChannel (same browser only). Renders nothing.
 */
export default function PresenterBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get("presentacion");
    if (flag === "1") sessionStorage.setItem(PRESENTATION_FLAG, "1");
    if (flag === "0") sessionStorage.removeItem(PRESENTATION_FLAG);
    if (sessionStorage.getItem(PRESENTATION_FLAG) !== "1" || typeof BroadcastChannel === "undefined") return;

    document.documentElement.classList.add("presentation");
    const bc = new BroadcastChannel(PRESENTER_CHANNEL);
    channel.current = bc;
    const hello = () => bc.postMessage({ type: "hello", path: window.location.pathname + window.location.search, step: currentStep() } satisfies PresenterMessage);
    const go = (step: number) => {
      const target = presenterScript[Math.min(Math.max(step, 0), presenterScript.length - 1)];
      sessionStorage.setItem(PRESENTATION_STEP, String(presenterScript.indexOf(target)));
      router.push(target.path);
    };
    const agent = (order: Extract<PresenterMessage, { type: "agent" }>) => {
      // The automation panel picks the order up when it mounts, or right away if it is on screen.
      sessionStorage.setItem(PENDING_AGENT_ORDER, JSON.stringify(order));
      if (window.location.pathname !== "/dashboard") router.push("/dashboard#automatizacion");
      window.dispatchEvent(new Event("fluuix:agent"));
    };

    bc.onmessage = ({ data }: MessageEvent<PresenterMessage>) => {
      if (data.type === "ping") hello();
      if (data.type === "goto") {
        if (data.step !== undefined) sessionStorage.setItem(PRESENTATION_STEP, String(data.step));
        router.push(data.path);
      }
      if (data.type === "refresh") window.dispatchEvent(new Event("fluuix:refresh"));
      if (data.type === "agent") agent(data);
      if (data.type === "planB") {
        localStorage.setItem(RAIL_STORAGE_KEY, JSON.stringify(data.state));
        // A full load on purpose: the simulator reads localStorage only when it mounts, and it may
        // already be on screen, so a client-side push would keep the old state.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/demo/dashboard");
      }
    };

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const step = currentStep() ?? -1;
      if (event.key === "ArrowRight" || event.key === "PageDown") { event.preventDefault(); go(step + 1); }
      else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); go(step - 1); }
      else if (event.key === "r" || event.key === "R") window.dispatchEvent(new Event("fluuix:refresh"));
      else if (event.key === "v" || event.key === "V") agent({ type: "agent", action: "veto" });
    };
    window.addEventListener("keydown", onKey);
    hello();
    return () => {
      window.removeEventListener("keydown", onKey);
      bc.close();
      channel.current = null;
      document.documentElement.classList.remove("presentation");
    };
  }, [router]);

  useEffect(() => {
    channel.current?.postMessage({ type: "hello", path: window.location.pathname + window.location.search, step: currentStep() } satisfies PresenterMessage);
  }, [pathname]);

  return null;
}

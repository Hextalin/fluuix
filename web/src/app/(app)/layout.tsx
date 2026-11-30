import type { ReactNode } from "react";
import AppShell from "@/components/shell/app-shell";

/** Shared shell (sidebar, header, wallet and network) for every treasury section, simulated or on Fuji. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}

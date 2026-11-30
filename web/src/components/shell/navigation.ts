import { Activity, ArrowDownUp, Banknote, Building2, CircleArrowDown, LayoutDashboard, type LucideIcon } from "lucide-react";

export type SectionId = "dashboard" | "mover" | "pagos" | "operativas" | "depositar" | "agente";
export type Section = {
  id: SectionId;
  name: string;
  icon: LucideIcon;
  /** In chain mode, the section reads and writes the Fuji vault. The rest still use simulated data (`03` A1). */
  onChain: boolean;
};

export const sections: Section[] = [
  { id: "dashboard", name: "Vista del grupo", icon: LayoutDashboard, onChain: true },
  { id: "mover", name: "Mover caja", icon: ArrowDownUp, onChain: true },
  { id: "pagos", name: "Pagos a proveedores", icon: Banknote, onChain: false },
  { id: "operativas", name: "Operativas", icon: Building2, onChain: false },
  { id: "depositar", name: "Depositar ARGt", icon: CircleArrowDown, onChain: false },
  { id: "agente", name: "Agente de tesorería", icon: Activity, onChain: false },
];

/** `/app` and unknown paths fall back to the group view. */
export function sectionFromPath(pathname: string): Section {
  const id = pathname.split("/")[1];
  return sections.find(section => section.id === id) ?? sections[0];
}

export const onChainSectionNames = sections.filter(section => section.onChain).map(section => section.name);

import { Suspense } from "react";
import EntityDetail from "@/components/entity-detail";

/**
 * Company detail at `/sociedades?id=N`. A query param instead of `/sociedades/[id]` keeps the route
 * static, so the shell's `usePathname` does not suspend with Cache Components; only the
 * `useSearchParams` read below needs the Suspense boundary.
 */
export default function EntityPage() {
  return <Suspense fallback={<p className="mt-10 text-xs text-sage" role="status">Cargando la sociedad…</p>}>
    <EntityDetail/>
  </Suspense>;
}

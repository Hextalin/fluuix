import type { Metadata } from "next";
import PresenterPanel from "@/components/presenter-panel";

export const metadata: Metadata = {
  title: "Fluuix · Modo presentación",
  robots: { index: false, follow: false },
};

/** Presenter panel (UI-06). The API behind it answers 404 unless PRESENTER_SECRET is set. */
export default function PresenterPage() {
  return <PresenterPanel/>;
}

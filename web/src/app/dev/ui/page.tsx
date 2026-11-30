import { notFound } from "next/navigation";
import Gallery from "./gallery";

/** Component gallery for development only: every shared component and its states on one page. */
export default function DevUiPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Gallery/>;
}

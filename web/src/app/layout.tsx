import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import PresenterBridge from "@/components/presenter-bridge";
import "./globals.css";
import "./fluuix.css";
import "./demo.css";
import "./rail.css";
import "./intercompany.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Absolute URL for the Open Graph image. On Vercel, Next falls back to the production domain anyway.
  metadataBase: process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN) : undefined,
  title: "Fluuix · Treasury Rail — Muchas empresas. Una sola caja.",
  description: "La tesorería de todo tu grupo en pesos digitales. Mové capital entre empresas del grupo en ARGt, registrá préstamos y aportes intercompany y explorá recomendaciones para la caja ociosa.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-AR"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        {/* Presenter mode: inert unless the tab was opened with ?presentacion=1. Suspense keeps usePathname from blocking prerendering. */}
        <Suspense fallback={null}><PresenterBridge/></Suspense>
      </body>
    </html>
  );
}

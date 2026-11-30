import { ImageResponse } from "next/og";

export const alt = "Fluuix · Treasury Rail — Muchas empresas. Una sola caja.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Preview when the link is shared (WhatsApp, LinkedIn, Slack). Built at build time with the brand colors. */
export default function Image() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#142e28", color: "#f6f8ef", padding: "72px 80px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 44, fontWeight: 700, letterSpacing: -2 }}>
        <div style={{ display: "flex", gap: 7, transform: "rotate(24deg)" }}>
          <div style={{ width: 10, height: 40, borderRadius: 6, background: "#d5f78b" }}/>
          <div style={{ width: 10, height: 54, borderRadius: 6, background: "#d5f78b" }}/>
          <div style={{ width: 10, height: 36, borderRadius: 6, background: "#d5f78b" }}/>
        </div>
        fluuix
        <span style={{ fontSize: 18, letterSpacing: 4, color: "#85a07c", marginLeft: 12 }}>TREASURY RAIL</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 84, lineHeight: 1.05, letterSpacing: -3 }}>
        <span>Muchas empresas.</span>
        <span style={{ color: "#d5f78b" }}>Una sola caja.</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: "#a6bda0" }}>
        <span>Tesorería del grupo en pesos digitales, sobre Avalanche</span>
        <span>Intercompany documentado</span>
      </div>
    </div>,
    size,
  );
}

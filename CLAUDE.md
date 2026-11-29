# CLAUDE.md — Fluuix · Treasury Rail

Contexto para cualquier sesión de Claude Code que trabaje en este repo. Leer primero.

## Qué es esto
- **Proyecto:** Fluuix (se escribe con doble "u") · **Producto:** Treasury Rail
- **Qué hace:** tesorería on-chain para holdings y empresas de LATAM. La caja de las sociedades del grupo está en stablecoins de moneda local de Twin (ARGt y sus equivalentes) sobre Avalanche, con movimientos intercompany instantáneos y documentados, pagos a proveedores y un agente que propone movimientos dentro de la política de la empresa. Se usa por interfaz web o por API y alimenta al ERP de la empresa: **no es un ERP**.
- **Origen:** prototipo construido en HackaTwin (7/11/2026). El README separa lo que se hizo durante el evento de lo que se agregó después.

## Equipo
- **Bernardo Ortiz (Berni):** GTM. No es técnico; se ocupa de estrategia, modelo de negocio, llegada a mercado y pitch. Escribe en español rioplatense.
- Hay otros integrantes técnicos en el equipo.

## Dónde está cada cosa
| Ruta | Contenido |
|---|---|
| `README.md` | Demo, evidencia on-chain, arquitectura, instalación y despliegue |
| `docs/fluuix-treasury-rail.md` | Documento de producto: problema, solución, marco legal, cliente, GTM y modelo de negocio |
| `docs/gtm-conceptos.md` | Conceptos explicados para no técnicos (gas, Foundry, ZK, financiamiento, monetización) |
| `resumen-500.md` | Resumen corto del proyecto |
| `contracts/` | Smart contracts con Foundry: `TreasuryVault` y `MockARGt` (la misma fuente verificada en Fuji), tests y script de deploy. Ver `contracts/README.md` |
| `web/` | App y API: Next.js 16 + Tailwind 4 + shadcn/ui, viem y Postgres (Supabase). Leer `web/AGENTS.md` antes de tocar código: Next 16 trae cambios importantes. Guía de Fuji en `web/TREASURY-RAIL.md` |

**No subir a este repo** notas de estrategia, perfiles de personas ni el pedido de presupuesto: el repo es público. Esos documentos viven fuera del repo.

## Stack
- **Contratos:** Solidity 0.8.34 + Foundry, OpenZeppelin 5. Referencia de buenas prácticas: https://github.com/defi-wonderland/solidity-foundry-boilerplate
- **Red:** Avalanche **Fuji** (chain ID 43113, RPC `https://api.avax-test.network/ext/bc/C/rpc`). Después, C-Chain.
- **Token:** hoy mARGt (mock de 18 decimales). El objetivo es usar ARGt oficial de Twin.
- **Explorador:** https://testnet.snowtrace.io
- **Docs de Avalanche para el LLM:** `claude mcp add avalanche-mcp --transport http https://build.avax.network/api/mcp`
- **Integraciones evaluadas:** eERC (privacidad), KUMPLY (KYC/KYB/KYA on-chain), 0xGasless (sin gas para el usuario), x402, Morpho.

## Comandos
- Tests web: desde `web/`, `node --experimental-strip-types --test scripts/treasury-rail.test.mjs scripts/treasury-automation.test.mjs`
- Tests de contratos: desde `contracts/`, `npm ci && forge test`

## Reglas de comunicación y producto (importante)
- **Nunca decir que ARGt "rinde".** La CNV frenó a Twin en marzo de 2026 por promocionar ARGt con rendimiento y levantó la sanción cuando quedó solo como medio de pago. Si hay rendimiento, viene de colocar la caja en un protocolo.
- **No prometer "eliminamos impuestos" ni mostrar un "impuesto al cheque ahorrado".** La frase correcta es: "los costos bancarios se pagan al entrar y al salir, no en cada movimiento interno".
- **Sueldos:** no prometer pago de sueldos en stablecoins (la ley laboral exige moneda de curso legal en cuenta sueldo). Pagos a proveedores, sí. Esto incluye datos de ejemplo, tests y comentarios.
- **Intercompany:** en Argentina es legal si está documentado como préstamo o aporte. Fluuix automatiza esa documentación y todo queda auditable.
- **Entre países:** no decir que la liquidación entre países "evita el banco" hasta tener una opinión legal cambiaria.
- Presentar el compliance (KYC/KYB, auditabilidad, plataforma non-custodial) como una ventaja. Tener la respuesta legal preparada, pero no ponerla en el centro del pitch.

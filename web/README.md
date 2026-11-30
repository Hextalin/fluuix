# Fluuix · web

App y API de Treasury Rail: Next.js 16, Tailwind 4, shadcn/ui, viem y Postgres (Supabase).

> Next 16 trae cambios importantes respecto de versiones anteriores. Antes de tocar código, leé [`AGENTS.md`](AGENTS.md).

## Modos

| `NEXT_PUBLIC_MODE` | Qué hace |
| --- | --- |
| `mock` (por defecto) | Simulador en el navegador con localStorage: depósitos, movimientos intercompany, rebalanceo, pagos en lote, operativas y el agente de colocación. No necesita wallet ni base de datos |
| `chain` | `/dashboard` y `/mover` leen y operan el vault de Avalanche Fuji con la wallet del tesorero; la API registra y concilia cada préstamo en Postgres e indexa los eventos del vault. Opcionalmente, la automatización con ventana de veto, que se ejecuta en el servidor según la política de cada operativa. El resto de las vistas sigue en modo simulado |

## Ejecutar

Con Node.js 22, desde esta carpeta:

```sh
npm ci
npm run dev
```

Abrí http://localhost:3000/dashboard. Para el modo `chain`, copiá [`.env.example`](.env.example) a `.env.local` y seguí [`TREASURY-RAIL.md`](TREASURY-RAIL.md#activar-intercompany-en-avalanche-fuji).

## Modo presentación

Para la demo en vivo, solo en el vault de demo (`TREASURY_AUTOMATION_VAULT`) y nunca en un deploy con clientes:

1. Configurá `PRESENTER_SECRET` (16 caracteres o más) y, si querés otros saldos de partida, `PRESENTER_SCENARIO`.
2. Abrí `/presentador` e ingresá la clave. El panel revisa el RPC, el gas y el rol de la wallet de automatización, la base, el indexador, el cron y el agente.
3. **Preparar escenario** deja las operativas con los saldos del guion (por defecto, Caja central 9,5 y Palermo 0,5), firmando con la wallet de automatización.
4. **Abrir pestaña proyectada** abre la app con `?presentacion=1` en el mismo navegador. Desde el panel se avanza el guion, se refrescan los saldos, se le pide al agente que evalúe o vete, y se pasa a la demo simulada si Fuji falla (plan B). En la pestaña proyectada, → y ← (o el clicker) avanzan, R refresca y V veta.

## Tests

```sh
npm test
```

Para el chequeo de tipos hacen falta los tipos que genera Next (`RouteContext`, `LayoutProps`); el script los genera antes:

```sh
npm run typecheck
```

## Estructura

| Ruta | Contenido |
| --- | --- |
| `src/app/` | Landing (`/`), la API en `src/app/api/` (`intercompany/`, `cotizacion/avax` y la pública `publico/actividad`), la imagen Open Graph y el cron en `src/app/api/cron/tesoreria/` |
| `src/app/(app)/` | Secciones de la tesorería (`/dashboard`, `/mover`, `/pagos`, `/operativas`, `/depositar`, `/agente`, el detalle `/sociedades?id=N` y la demo sin wallet en `/demo/*`) con un layout compartido |
| `src/lib/treasury-view.ts` | Cálculos de la vista del grupo: salud de cada cuenta, posiciones intercompany, actividad e historia de saldos a partir de los eventos del vault, días de caja |
| `src/app/dev/ui/` | Galería de componentes y estados. Solo responde con `npm run dev` |
| `src/app/presentador/` | Panel del modo presentación (la API está en `src/app/api/presentador/` y la lógica en `src/lib/presenter.ts`) |
| `src/components/shell/` | Sidebar, header con red y wallet, sesión y conexión de la wallet |
| `src/components/treasury/` | Componentes base: montos, direcciones, estados, pasos y progreso de una transacción |
| `src/components/` | Landing, dashboard simulado, dashboard en Fuji, panel de automatización y agente |
| `src/lib/treasury-rail.ts` | Simulador del vault, usado en modo `mock` y en los tests |
| `src/lib/treasury-policy.ts` | Política de tesorería por operativa: la de la demo, la guardada en Postgres y la validación de la API |
| `src/lib/treasury-automation.ts` | Cuándo proponer un préstamo, a qué operativa, desde cuál y si sigue siendo válido |
| `src/lib/vault-events.ts` | Normalización y decodificación de los eventos del vault, y el plan de sincronización del indexador |
| `src/lib/server/` | Sesión con firma de wallet, acceso a Fuji, base de datos, conciliación, automatización e indexador |
| `db/` | Migraciones de Postgres (aplicarlas en orden) |
| `vercel.json` | Cron diario de `/api/cron/tesoreria` |
| `scripts/` | Tests con `node:test` |

Los contratos están en [`../contracts`](../contracts/README.md).

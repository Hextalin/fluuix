-- Tiempo de confirmación de cada movimiento intercompany, medido por el navegador del tesorero (UI-03):
-- desde que la wallet devolvió el hash hasta que vio el recibo. La vista del grupo muestra la mediana (UI-04).
-- Opcional: sin esta migración la app sigue funcionando y la mediana sale de lo medido en cada navegador.
BEGIN;

ALTER TABLE intercompany_operations
    ADD COLUMN IF NOT EXISTS settlement_ms integer CHECK (settlement_ms BETWEEN 0 AND 600000);

CREATE INDEX IF NOT EXISTS intercompany_settlement_recent
    ON intercompany_operations (vault_address, confirmed_at DESC) WHERE settlement_ms IS NOT NULL;

COMMIT;

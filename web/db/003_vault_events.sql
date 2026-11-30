-- Eventos del vault indexados desde Fuji (TreasuryVault y AccessControl).
-- Los escribe src/lib/server/vault-indexer.ts desde el cron y desde GET /api/intercompany/eventos.
BEGIN;

CREATE TABLE IF NOT EXISTS vault_events (
    vault_address text NOT NULL CHECK (vault_address ~ '^0x[0-9a-f]{40}$'),
    block_number bigint NOT NULL CHECK (block_number >= 0),
    log_index integer NOT NULL CHECK (log_index >= 0),
    tx_hash text NOT NULL CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
    -- NULL si el evento no está en la ABI de la app: se guarda igual para no perder la auditoría.
    event_name text,
    args jsonb,
    topics jsonb NOT NULL,
    data text NOT NULL CHECK (data ~ '^0x[0-9a-f]*$'),
    block_time timestamptz,
    indexed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (vault_address, block_number, log_index)
);

CREATE INDEX IF NOT EXISTS vault_events_tx ON vault_events (tx_hash);
CREATE INDEX IF NOT EXISTS vault_events_by_name ON vault_events (vault_address, event_name, block_number DESC);

-- Último bloque indexado de forma completa, por vault.
CREATE TABLE IF NOT EXISTS vault_index_state (
    vault_address text PRIMARY KEY CHECK (vault_address ~ '^0x[0-9a-f]{40}$'),
    last_block bigint NOT NULL CHECK (last_block >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE vault_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE vault_index_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vault_events, vault_index_state FROM PUBLIC, anon, authenticated;

COMMIT;

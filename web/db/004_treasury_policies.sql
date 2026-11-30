-- Política de tesorería por vault y operativa. Sin filas para un vault, la app usa la política de la demo
-- (Palermo, ID 1, se repone desde Caja central, que conserva 5 tokens). Ver src/lib/treasury-policy.ts.
BEGIN;

CREATE TABLE IF NOT EXISTS treasury_policies (
    vault_address text NOT NULL CHECK (vault_address ~ '^0x[0-9a-f]{40}$'),
    account_id integer NOT NULL CHECK (account_id >= 0),
    -- true: el agente vigila esta operativa y le propone préstamos cuando le falta caja.
    monitored boolean NOT NULL,
    minimum numeric(78, 0) CHECK (minimum >= 0),
    target numeric(78, 0),
    max_loan numeric(78, 0) CHECK (max_loan > 0),
    rate_bps smallint CHECK (rate_bps BETWEEN 0 AND 10000),
    veto_seconds integer CHECK (veto_seconds BETWEEN 5 AND 3600),
    -- No nulo: la operativa puede prestar, conservando esta reserva.
    funding_reserve numeric(78, 0) CHECK (funding_reserve >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (vault_address, account_id),
    CHECK (NOT monitored OR (
        account_id > 0 AND minimum IS NOT NULL AND target IS NOT NULL AND target > minimum
        AND max_loan IS NOT NULL AND rate_bps IS NOT NULL AND veto_seconds IS NOT NULL
    )),
    CHECK (monitored OR funding_reserve IS NOT NULL)
);

ALTER TABLE treasury_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON treasury_policies FROM PUBLIC, anon, authenticated;

COMMIT;

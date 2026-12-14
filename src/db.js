import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function openDb(path = process.env.FINANCAS_DB ?? join(ROOT, 'data', 'financas.db')) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id         INTEGER PRIMARY KEY,
      source_key TEXT NOT NULL UNIQUE,
      type       TEXT NOT NULL CHECK (type IN ('checking', 'credit_card')),
      bank       TEXT
    );

    -- Valores em centavos (inteiro) para nunca ter erro de ponto flutuante.
    -- Convenção do OFX do Nubank: negativo = saiu dinheiro, positivo = entrou.
    CREATE TABLE IF NOT EXISTS transactions (
      id                INTEGER PRIMARY KEY,
      account_id        INTEGER NOT NULL REFERENCES accounts(id),
      fitid             TEXT NOT NULL,
      dedupe_key        TEXT NOT NULL UNIQUE,
      date              TEXT NOT NULL,
      amount_cents      INTEGER NOT NULL,
      memo              TEXT NOT NULL,
      merchant          TEXT NOT NULL,
      installment_no    INTEGER,
      installment_total INTEGER,
      category          TEXT,
      -- internal = movimentação entre "bolsos" (RDB, fatura, Pix no crédito):
      -- fica fora de receitas/despesas para não contar em dobro.
      kind              TEXT NOT NULL DEFAULT 'expense'
                        CHECK (kind IN ('expense', 'income', 'internal'))
    );

    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_merchant ON transactions(merchant);
  `);
  return db;
}

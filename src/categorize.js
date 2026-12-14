import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './db.js';

export const DEFAULT_RULES = join(ROOT, 'rules.json');
// Regras criadas por você (comando "classify"). Têm prioridade sobre as padrão.
export const USER_RULES = join(ROOT, 'rules.user.json');

const loadFile = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []);

export function loadRules() {
  return [...loadFile(USER_RULES), ...loadFile(DEFAULT_RULES)].map((r) => ({
    ...r,
    re: new RegExp(r.pattern, 'i'),
  }));
}

// Primeira regra que casar com o MEMO vence. Sem regra: categoria nula
// (vai para a fila "pending") e o tipo segue o sinal do valor.
export function classifyTx(tx, rules) {
  const signKind = tx.amount_cents < 0 ? 'expense' : 'income';
  const rule = rules.find((r) => r.re.test(tx.memo));
  if (!rule) return { category: null, kind: signKind };
  return { category: rule.category, kind: rule.internal ? 'internal' : signKind };
}

export function applyRules(db) {
  const rules = loadRules();
  const rows = db.prepare('SELECT id, memo, amount_cents FROM transactions').all();
  const update = db.prepare('UPDATE transactions SET category = ?, kind = ? WHERE id = ?');

  db.exec('BEGIN');
  try {
    for (const row of rows) {
      const { category, kind } = classifyTx(row, rules);
      update.run(category, kind, row.id);
    }

    // Pix no crédito: a conta registra a entrada (valor adicionado pelo cartão) e a
    // saída do Pix com o mesmo FITID + ":reversal". Os dois se anulam na conta;
    // a despesa de verdade é a linha "Pix no Crédito - ..." da fatura do cartão.
    db.exec(`
      UPDATE transactions
         SET category = 'Pix no crédito (par)', kind = 'internal'
       WHERE fitid LIKE '%:reversal'
          OR fitid IN (SELECT substr(fitid, 1, length(fitid) - 9)
                         FROM transactions WHERE fitid LIKE '%:reversal')
    `);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return rows.length;
}

export function listRules() {
  return { user: loadFile(USER_RULES), default: loadFile(DEFAULT_RULES) };
}

export function removeUserRule(db, pattern) {
  const rules = loadFile(USER_RULES).filter((r) => r.pattern !== pattern);
  writeFileSync(USER_RULES, JSON.stringify(rules, null, 2) + '\n');
  applyRules(db);
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "Cada classificação vira uma regra": grava em rules.user.json e reaplica.
export function addUserRule(db, merchant, category, { internal = false } = {}) {
  const rules = loadFile(USER_RULES);
  const pattern = escapeRegex(merchant.trim());
  const rest = rules.filter((r) => r.pattern !== pattern);
  const rule = { pattern, category };
  if (internal) rule.internal = true;
  writeFileSync(USER_RULES, JSON.stringify([rule, ...rest], null, 2) + '\n');

  applyRules(db);
  const re = new RegExp(pattern, 'i');
  return db
    .prepare('SELECT memo FROM transactions')
    .all()
    .filter((r) => re.test(r.memo)).length;
}

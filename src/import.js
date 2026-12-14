import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { applyRules } from './categorize.js';
import { parseMemo } from './normalize.js';
import { parseOfx } from './ofx.js';

const TYPE_LABEL = { checking: 'conta', credit_card: 'cartão' };

// Reimportar o mesmo arquivo (ou janelas que se sobrepõem) é seguro: a chave de
// deduplicação inclui o FITID mas também data, valor e descrição, porque o
// Nubank reutiliza o mesmo FITID em linhas diferentes (ex.: a compra e o IOF dela).
export function importFiles(db, paths) {
  const findAccount = db.prepare('SELECT id FROM accounts WHERE source_key = ?');
  const insertAccount = db.prepare('INSERT INTO accounts (source_key, type, bank) VALUES (?, ?, ?)');
  const insertTx = db.prepare(`
    INSERT OR IGNORE INTO transactions
      (account_id, fitid, dedupe_key, date, amount_cents, memo, merchant, installment_no, installment_total)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const results = [];
  for (const path of paths) {
    const ofx = parseOfx(path);

    db.exec('BEGIN');
    try {
      const existing = findAccount.get(ofx.accountKey);
      const accountId = existing
        ? existing.id
        : Number(insertAccount.run(ofx.accountKey, ofx.type, ofx.bank).lastInsertRowid);

      let added = 0;
      let duplicates = 0;
      for (const t of ofx.transactions) {
        const dedupeKey = createHash('sha1')
          .update([ofx.accountKey, t.fitid, t.date, t.amountCents, t.memo].join('|'))
          .digest('hex');
        const { merchant, installment } = parseMemo(t.memo);
        const res = insertTx.run(
          accountId,
          t.fitid,
          dedupeKey,
          t.date,
          t.amountCents,
          t.memo,
          merchant,
          installment?.no ?? null,
          installment?.total ?? null,
        );
        if (res.changes) added++;
        else duplicates++;
      }
      db.exec('COMMIT');

      results.push({
        file: basename(path),
        kind: TYPE_LABEL[ofx.type],
        period: `${ofx.periodStart} a ${ofx.periodEnd}`,
        total: ofx.transactions.length,
        added,
        duplicates,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  applyRules(db);
  return results;
}

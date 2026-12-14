// Consultas compartilhadas entre a CLI e o servidor web.

export function getMonthlySummary(db) {
  return db
    .prepare(
      `SELECT substr(date, 1, 7) AS month,
              SUM(CASE WHEN kind = 'income'  THEN amount_cents ELSE 0 END) AS income,
              SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END) AS expense,
              COUNT(*) AS n
         FROM transactions GROUP BY 1 ORDER BY 1`,
    )
    .all();
}

export function getPendingCount(db) {
  return db
    .prepare("SELECT COUNT(DISTINCT merchant) AS n FROM transactions WHERE category IS NULL")
    .get().n;
}

export function getMonthDetail(db, month) {
  const rows = db
    .prepare(
      `SELECT COALESCE(category, 'Sem categoria') AS category, kind,
              SUM(amount_cents) AS total, COUNT(*) AS n
         FROM transactions WHERE substr(date, 1, 7) = ? GROUP BY 1, 2`,
    )
    .all(month);

  const of = (kind) =>
    rows.filter((r) => r.kind === kind).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const sum = (list) => list.reduce((s, r) => s + r.total, 0);

  const expenses = of('expense');
  const income = of('income');
  const internal = of('internal');

  return { month, expenses, income, internal, totalExpense: sum(expenses), totalIncome: sum(income) };
}

export function getPending(db, limit = 60) {
  return db
    .prepare(
      `SELECT merchant, COUNT(*) AS n, SUM(amount_cents) AS total, MIN(date) AS first, MAX(date) AS last
         FROM transactions WHERE category IS NULL
        GROUP BY merchant ORDER BY ABS(SUM(amount_cents)) DESC LIMIT ?`,
    )
    .all(limit);
}

#!/usr/bin/env node
import { addUserRule, applyRules } from './categorize.js';
import { openDb } from './db.js';
import { importFiles } from './import.js';
import { getMonthDetail, getMonthlySummary, getPending, getPendingCount } from './queries.js';

const brl = (cents) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const padR = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);

const USAGE = `Uso:
  npm run import -- <arquivo.ofx> [outro.ofx ...]   importa extrato da conta e/ou fatura do cartão
  npm run report                                     resumo de todos os meses
  npm run report -- 2026-09                          detalhe de um mês por categoria
  npm run pending                                    contrapartes ainda sem categoria
  npm run classify -- "NOME" "Categoria"             cria regra e reaplica (use --internal para fora do resultado)
  npm run reapply                                    reaplica as regras (após editar rules.json)
  npm run ui                                          abre a interface web em http://localhost:4173`;

function cmdImport(db, files) {
  if (!files.length) return console.log(USAGE);
  for (const r of importFiles(db, files)) {
    console.log(
      `${r.file} [${r.kind}, ${r.period}]: ${r.total} linhas, ${r.added} novas, ${r.duplicates} já existentes`,
    );
  }
  const left = getPendingCount(db);
  if (left) console.log(`\n${left} contrapartes sem categoria. Veja com: npm run pending`);
}

function cmdReportAll(db) {
  const rows = getMonthlySummary(db);
  if (!rows.length) return console.log('Nada importado ainda. Use: npm run import -- arquivo.ofx');

  console.log(`${padR('Mês', 9)}${padL('Receitas', 16)}${padL('Despesas', 16)}${padL('Saldo', 16)}${padL('Linhas', 8)}`);
  for (const r of rows) {
    console.log(
      `${padR(r.month, 9)}${padL(brl(r.income), 16)}${padL(brl(-r.expense), 16)}${padL(brl(r.income + r.expense), 16)}${padL(r.n, 8)}`,
    );
  }
  console.log('\nRDB, pagamento de fatura e Pix no crédito ficam fora (movimentações internas).');
}

function cmdReportMonth(db, month) {
  const { expenses, income, internal, totalExpense, totalIncome } = getMonthDetail(db, month);
  if (!expenses.length && !income.length && !internal.length) return console.log(`Sem transações em ${month}.`);
  const totalExp = Math.abs(totalExpense);

  console.log(`=== ${month} ===\n\nDespesas`);
  for (const r of expenses) {
    const pct = totalExp ? ((Math.abs(r.total) / totalExp) * 100).toFixed(0) : 0;
    console.log(`  ${padR(r.category, 28)}${padL(brl(-r.total), 16)}${padL(pct + '%', 6)}${padL(r.n + 'x', 6)}`);
  }
  console.log(`  ${padR('TOTAL', 28)}${padL(brl(totalExp), 16)}`);

  console.log('\nReceitas');
  for (const r of income) console.log(`  ${padR(r.category, 28)}${padL(brl(r.total), 16)}${padL(r.n + 'x', 12)}`);
  console.log(`  ${padR('TOTAL', 28)}${padL(brl(totalIncome), 16)}`);

  console.log(`\nSaldo do mês (receitas - despesas): ${brl(totalIncome + totalExpense)}`);

  if (internal.length) {
    console.log('\nMovimentações internas (fora do resultado, valor líquido)');
    for (const r of internal) console.log(`  ${padR(r.category, 28)}${padL(brl(r.total), 16)}${padL(r.n + 'x', 12)}`);
  }
}

function cmdPending(db) {
  const rows = getPending(db);
  if (!rows.length) return console.log('Tudo categorizado.');

  console.log(`${padR('Contraparte', 40)}${padL('Qtd', 5)}${padL('Total', 16)}  Período`);
  for (const r of rows) {
    console.log(`${padR(r.merchant.slice(0, 38), 40)}${padL(r.n, 5)}${padL(brl(r.total), 16)}  ${r.first} a ${r.last}`);
  }
  console.log('\nClassifique com: npm run classify -- "CONTRAPARTE" "Categoria"');
}

function cmdClassify(db, args) {
  const internal = args.includes('--internal');
  const [merchant, category] = args.filter((a) => a !== '--internal');
  if (!merchant || !category) return console.log(USAGE);
  const n = addUserRule(db, merchant, category, { internal });
  console.log(`Regra salva: "${merchant.toUpperCase()}" -> ${category}${internal ? ' (interna)' : ''}. ${n} transações afetadas.`);
}

const [cmd, ...args] = process.argv.slice(2);
const db = openDb();
try {
  switch (cmd) {
    case 'import': cmdImport(db, args); break;
    case 'report': args[0] ? cmdReportMonth(db, args[0]) : cmdReportAll(db); break;
    case 'pending': cmdPending(db); break;
    case 'classify': cmdClassify(db, args); break;
    case 'reapply': console.log(`${applyRules(db)} transações reprocessadas.`); break;
    default: console.log(USAGE);
  }
} finally {
  db.close();
}

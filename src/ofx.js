import { readFileSync } from 'node:fs';

// O Nubank declara USASCII/1252 em alguns arquivos e UTF-8 em outros, mas o
// cabeçalho nem sempre corresponde ao conteúdo. Tenta UTF-8 estrito e cai
// para windows-1252 se o arquivo não for UTF-8 válido.
export function decodeBuffer(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

// OFX 1.x é SGML: as tags folha podem não ter fechamento. Lê o valor até
// o próximo '<' ou quebra de linha, o que funciona com e sem </TAG>.
function field(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i'));
  return m ? m[1].trim() : null;
}

function unescapeEntities(s) {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function toIsoDate(dt) {
  // 20260828000000[-3:BRT] -> 2026-08-28 (a data já vem em horário de Brasília)
  return `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`;
}

function toCents(raw) {
  let s = raw.trim();
  if (!s.includes('.') && s.includes(',')) s = s.replace(',', '.');
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`Valor inválido no OFX: "${raw}"`);
  return Math.round(n * 100);
}

export function parseOfx(path) {
  const text = decodeBuffer(readFileSync(path));

  const accountKey = field(text, 'ACCTID');
  if (!accountKey) {
    throw new Error(`${path}: ACCTID não encontrado (não parece um OFX válido)`);
  }

  const type = /<CCSTMTRS>/i.test(text) ? 'credit_card' : 'checking';
  const bank = field(text, 'ORG');
  const dtStart = field(text, 'DTSTART');
  const dtEnd = field(text, 'DTEND');

  const transactions = text
    .split(/<STMTTRN>/i)
    .slice(1)
    .map((chunk) => chunk.split(/<\/STMTTRN>/i)[0])
    .map((block) => {
      const dt = field(block, 'DTPOSTED');
      const amt = field(block, 'TRNAMT');
      const fitid = field(block, 'FITID');
      if (!dt || !amt || !fitid) {
        throw new Error(`${path}: transação incompleta: ${block.slice(0, 120)}`);
      }
      return {
        fitid,
        type: field(block, 'TRNTYPE'),
        date: toIsoDate(dt),
        amountCents: toCents(amt),
        memo: unescapeEntities(field(block, 'MEMO') ?? '').replace(/\s+/g, ' ').trim(),
      };
    });

  return {
    accountKey,
    type,
    bank,
    periodStart: dtStart ? toIsoDate(dtStart) : null,
    periodEnd: dtEnd ? toIsoDate(dtEnd) : null,
    transactions,
  };
}

// Extrai o "estabelecimento/contraparte" e a parcela a partir do MEMO do Nubank.
// Exemplos:
//   "Compra no débito - SHOPPER"                              -> SHOPPER
//   "Transferência enviada pelo Pix - AMAZON.COM.BR - 15.436.940/0001-03 - EBANX..." -> AMAZON.COM.BR
//   "Pix no Crédito - RADIOCLINIC - 3/10"                     -> RADIOCLINIC (parcela 3 de 10)

const PREFIXES = [
  /^Transferência enviada pelo Pix - /i,
  /^Transferência recebida pelo Pix - /i,
  /^Transferência recebida - /i,
  /^Compra no débito via NuPay - /i,
  /^Compra no débito - /i,
  /^Pagamento de boleto efetuado - /i,
  /^Pix no Crédito - /i,
];

export function parseMemo(memo) {
  let s = memo.replace(/\s+/g, ' ').trim();

  let installment = null;
  const inst = s.match(/ - (\d{1,2})\/(\d{1,2})$/);
  if (inst) {
    installment = { no: Number(inst[1]), total: Number(inst[2]) };
    s = s.slice(0, inst.index);
  }

  for (const prefix of PREFIXES) {
    if (prefix.test(s)) {
      s = s.replace(prefix, '');
      break;
    }
  }

  s = s.replace(/\s*\(Transferência enviada\)\s*$/i, '');
  // Corta a parte de documento/banco: " - •••.123.456-•• - ..." ou " - 12.345.678/0001-90 - ..."
  s = s.split(/ - (?:•••|\d{2}\.\d{3}\.\d{3}\/)/)[0];
  // Nome de MEI vem com prefixo do CNPJ: "37.577.677 NOME"
  s = s.replace(/^\d{2}\.\d{3}\.\d{3}\s+/, '');

  return { merchant: s.trim().toUpperCase(), installment };
}

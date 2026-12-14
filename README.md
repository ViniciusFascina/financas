# Finanças

Controle de finanças pessoais que roda localmente: importa os extratos OFX do Nubank (conta e fatura do cartão), categoriza os lançamentos por regras e gera relatórios mensais no terminal ou numa interface web.

## Funcionalidades

- Importação de OFX da conta e do cartão, sem duplicar lançamentos já importados
- Categorização por regras (expressões regulares em `rules.json`)
- Cada classificação manual vira uma regra nova e é reaplicada aos lançamentos antigos
- Movimentações internas (pagamento de fatura, aplicação/resgate) ficam fora do resultado do mês
- Relatório mensal por categoria, pelo terminal ou pela interface web

## Stack

Node.js 22.13+ sem dependências externas (`node:sqlite` e `node:http`).

## Uso

```bash
npm run import -- extrato.ofx fatura.ofx   # importa os arquivos
npm run report                             # resumo de todos os meses
npm run report -- 2026-09                  # detalhe de um mês
npm run pending                            # contrapartes ainda sem categoria
npm run classify -- "NOME" "Categoria"     # cria regra e reaplica
npm run ui                                 # interface web em http://localhost:4173
```

O banco (`data/`), os extratos (`*.ofx`) e as regras pessoais (`rules.user.json`) ficam fora do repositório.

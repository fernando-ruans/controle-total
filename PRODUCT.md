# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: React 19 + Vite + TypeScript on Cloudflare Workers with Static Assets; Hono API; Firebase Authentication (Google); Neon PostgreSQL through the Neon HTTP driver; Drizzle ORM.

## Users

Uma pessoa organizando as próprias finanças no Brasil. O uso principal acontece na revisão mensal das contas, cartões e compras parceladas, no computador ou no celular. A pessoa quer entender quanto entrou, quanto saiu, o que ainda está em aberto e se o mês fechou positivo, sem manter uma planilha manual.

## Product Purpose

Substituir o fluxo da planilha “Controle Total” por um app de finanças pessoais direto ao ponto. Sucesso significa lançar o mês em poucos minutos, ver o saldo com confiança, acompanhar compromissos futuros e manter metas e investimentos simples no mesmo lugar.

## Positioning

Um livro-caixa mensal contemporâneo, não um painel financeiro genérico. A estrutura central continua sendo receita, despesa, status pago/em aberto, total e saldo, agora com contas recorrentes e parcelamentos que se organizam sozinhos.

## Operating Context

Usado em sessões curtas, principalmente no fechamento do mês e ao registrar uma compra. O app abre no mês atual, começa vazio e cria apenas categorias padrão. A conta é individual e protegida por login Google. Valores são em BRL e o fuso é America/Sao_Paulo.

## Capabilities and Constraints

- Lançamentos de receita e despesa com data, categoria, conta, status e observação.
- Contas fixas mensais e compras parceladas geradas de forma idempotente.
- Orçamentos mensais por categoria, metas com aportes e investimentos com valores informados manualmente.
- Exportação CSV do mês, backup JSON e exclusão da conta.
- Sem importação da planilha, sem sincronização bancária, sem cotações automáticas, sem anexos, sem múltiplas moedas e sem aplicativo nativo nesta versão.

## Brand Commitments

O nome “Controle Total” vem da planilha de origem e deve ser preservado. A marca usa um gráfico de barras laranja com uma seta ascendente em azul-petróleo. Os assets oficiais ficam em `public/brand/logo.png`, `logo-icon.png` e `logo-reverse.png`; o favicon usa `logo-icon.png`. O produto fala em português do Brasil, com tom direto, calmo e adulto. Não usar jargão de investimento ou linguagem de banco para tarefas simples.

## Evidence on Hand

A planilha `CONTROLE TOTAL.xlsx` documenta o fluxo original: blocos mensais com DESCRIÇÃO, VALOR e STATUS, receita do mês, TOTAL, SALDO e fechamento anual. O app não deve inventar histórico financeiro do usuário.

## Product Principles

1. O mês é a unidade de trabalho; qualquer resumo precisa voltar para os lançamentos que o formam.
2. Status e pendências são informação de primeira classe, não detalhe escondido.
3. Automação deve ser previsível: nada duplica, e o histórico pago não desaparece.
4. Metas e investimentos ficam simples e manuais, sem prometer precisão que o produto não possui.
5. A interface deve ser legível em uma revisão rápida e não exigir treinamento.

## Accessibility & Inclusion

Meta WCAG 2.2 AA: navegação por teclado, foco visível, contraste adequado, alvos de toque de pelo menos 44 px, rótulos explícitos, mensagens de erro associadas aos campos e respeito a `prefers-reduced-motion`.

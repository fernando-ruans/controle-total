<p align="center">
  <img src="docs/readme-hero.png" alt="Controle Total — Finanças pessoais" width="100%" />
</p>

<h1 align="center">Controle Total</h1>

<p align="center">
  Um app de finanças pessoais que transforma o controle mensal de uma planilha em uma experiência clara, rápida e segura.
</p>

<p align="center">
  <a href="https://controle-total.teste-cloud22.workers.dev"><strong>Abrir o app publicado</strong></a>
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" />
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare_Workers-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white" />
  <img alt="Hono" src="https://img.shields.io/badge/Hono-E36002?style=for-the-badge" />
  <img alt="Neon" src="https://img.shields.io/badge/Neon-00E599?style=for-the-badge&logo=neon&logoColor=0B1F16" />
  <img alt="Firebase Auth" src="https://img.shields.io/badge/Firebase_Auth-FFCA28?style=for-the-badge&logo=firebase&logoColor=1B241D" />
</p>

## A visão do produto

O Controle Total nasceu do fluxo de uma planilha real: receita do mês, despesas, status pago/em aberto, total gasto e saldo. O app preserva essa lógica mensal e acrescenta planejamento, metas, investimentos e uma visão anual.

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="Visão mensal do Controle Total" width="68%" />
  <img src="docs/screenshots/mobile.png" alt="Visão mensal no celular" width="24%" />
</p>

<p align="center"><sub>Capturas com dados de demonstração.</sub></p>

### Panorama anual

Além do mês, o app mostra o ano inteiro, a comparação com o período anterior e um modo **Todo o período**.

<p align="center">
  <img src="docs/screenshots/panorama.png" alt="Panorama anual do Controle Total" width="100%" />
</p>

## O que está pronto

- **Controle mensal:** lançamentos de receita e despesa com data, categoria, conta, observação e status pago/em aberto.
- **Fechamento do mês:** receitas, despesas, saldo previsto, saldo realizado, economia e pendências.
- **Planejamento:** orçamentos por categoria, contas fixas e compras parceladas com geração idempotente.
- **Metas:** alvo, prazo, aportes, progresso e aporte mensal necessário.
- **Investimentos:** portfólio manual com valor investido, valor atual, resultado e distribuição por classe.
- **Panorama:** totais anuais, gráfico de 12 meses, categorias, tabela mês a mês e comparação com o ano anterior.
- **Conta individual:** login Google, dados isolados por usuário, exportação CSV/JSON e exclusão dos dados.
- **Assistente:** chat com IA (Gemini) que registra lançamentos, marca pagamentos, cria metas, orçamentos e parcelas, e responde perguntas com base nos seus dados. Ele descobre os modelos disponíveis da sua chave antes de responder e troca de modelo automaticamente em caso de remoção, erro ou limite de quota.
- **Responsivo:** barra lateral no desktop e navegação inferior no celular.

## Stack

| Camada | Escolha | Por que |
| --- | --- | --- |
| Interface | React 19 + TypeScript | Componentes previsíveis, tipagem forte e boa ergonomia para telas densas. |
| Build | Vite 8 | Ciclo curto de desenvolvimento e build leve. |
| Edge | Cloudflare Workers + Static Assets | Frontend e API no mesmo domínio, com deploy simples e HTTPS automático. |
| API | Hono + Zod | Rotas pequenas, middlewares claros e validação de entrada. |
| Banco | Neon PostgreSQL | Postgres serverless, região de São Paulo no plano gratuito. |
| ORM | Drizzle ORM | Esquema explícito, migrações em SQL e consultas tipadas. |
| Auth | Firebase Authentication | Login Google pronto para web e tokens verificados no Worker. |
| Dados no cliente | TanStack Query | Cache, invalidação e estados de carregamento sem estado global desnecessário. |
| Formulários | React Hook Form + Zod | Validação declarativa e foco no fluxo de criação. |
| Testes | Vitest + Playwright | Regras financeiras, API local/demo e fluxos reais de navegador. |

## Arquitetura

```mermaid
flowchart LR
  U[Browser] -->|Google ID token| W[Cloudflare Worker]
  W --> S[Static Assets: React]
  W --> A[Firebase Auth / JWKS]
  W -->|HTTP driver| N[(Neon Postgres)]
  V[Vercel Marketplace] -. provisiona .-> N
```

O frontend React é servido pelos Static Assets do Worker. A API em `/api/*` roda primeiro no Worker, valida o token Firebase e consulta o Neon. A Vercel foi usada apenas para provisionar o banco no Marketplace; a aplicação não roda nela.

## Decisões de engenharia

- **Dinheiro em centavos.** Nenhum cálculo financeiro usa `float`; os valores são inteiros e formatados apenas na borda da interface.
- **Isolamento por usuário.** O UID do Firebase é a chave de propriedade de categorias, lançamentos, orçamentos, metas e investimentos. Toda consulta inclui `user_id`.
- **Token verificado no servidor.** O Worker valida assinatura, emissor e audiência do ID token com `jose` e o JWKS do Google. O cliente nunca acessa o banco diretamente.
- **Recorrência idempotente.** O índice único de `(recurring_rule_id, month)` impede que abrir o mesmo mês duplique contas fixas.
- **Parcelas previsíveis.** O total é dividido em centavos e a primeira parcela absorve a diferença de arredondamento. Datas usam o último dia válido do mês.
- **API antes do SPA.** `run_worker_first: ["/api/*"]` garante que `/api/*` chegue ao Worker em vez de cair no fallback `index.html`.
- **Gráficos em CSS.** O gráfico de meses é desenhado com barras e transformações CSS, evitando uma biblioteca de charts no bundle.
- **Rotas carregadas sob demanda.** Cada tela é um chunk separado, e o bundle inicial contém apenas o necessário para entrar no app.
- **Modo demonstração isolado.** Sem configuração de Firebase, o ambiente local usa dados de exemplo no `localStorage`; produção nunca usa esse caminho.

## Estrutura

```text
src/          React, páginas, componentes, consultas e cliente demo
worker/       Hono, autenticação, repositório e regras da API
drizzle/      Migrações SQL versionadas
e2e/          Testes de navegador com Playwright
scripts/      Geração dos assets da marca e das capturas do README
public/brand/ Logo completa, símbolo e versão clara
```

## Rodar localmente

```bash
npm install
npm run dev
```

Sem as variáveis do Firebase, o app abre em **modo demonstração** com dados de exemplo. Para usar o backend real localmente, crie `.env` e `.dev.vars` a partir dos arquivos de exemplo.

Verificações do projeto:

```bash
npm run typecheck
npm run lint
npm run test
npm run test:e2e
npm run build
```

## Configuração de produção

### Firebase

1. Crie um projeto no Firebase e ative **Authentication → Google**.
2. Registre um app Web e preencha as variáveis públicas `VITE_FIREBASE_*` mostradas em `.env.example`.
3. Adicione o domínio do Worker em **Authentication → Settings → Authorized domains**.

### Assistente (Kilo Auto Free + Gemini)

O chatbot usa o Kilo Gateway (compatível com OpenAI) como provedor principal, com o roteador gratuito kilo-auto/free, e o Google AI Studio (Gemini) como fallback automático. Configure KILO_API_KEY e GEMINI_API_KEY no .dev.vars (local) ou como secrets do Worker (produção).

Antes de cada conversa o Worker valida no catálogo do gateway se o kilo-auto/free está disponível (com cache de 30 min). Se o Kilo falhar por instabilidade, timeout, limite ou erro, a mesma conversa continua no Gemini. O fallback do Gemini é resiliente a mudanças de catálogo: ele consulta o endpoint ListModels da chave, filtra os modelos de texto disponíveis, prioriza a família flash mais recente e, se um modelo falhar (removido, 404, limite de quota ou instabilidade), refaz a descoberta e tenta o próximo automaticamente.

O assistente tem acesso somente ao usuário autenticado: o contexto e as ações passam pelo mesmo isolamento por UID do restante da API. Sem nenhuma das duas chaves, o botão do assistente responde que o recurso ainda não está configurado.


## App Android local (APK)

O projeto android/ empacota o app com Capacitor em modo totalmente local:

- cadastro e login locais (senha com PBKDF2) e dados financeiros persistidos em um banco SQLite no aparelho (sql.js + IndexedDB), separados por usuário;
- o único recurso externo é o assistente de IA, configurável em Ajustes → Assistente de IA: endpoint compatível com OpenAI (/chat/completions), modelo e chave opcional. O padrão aponta para o Kilo Gateway (https://ai-gateway.kilo.ai/api/v1, modelo kilo-auto/free);
- o assistente executa as mesmas ações (lançamentos, metas, orçamentos etc.) diretamente no SQLite do aparelho.

Build local:

    npm run build:local
    npm run android:sync
    npm run android:apk

O APK fica em android/app/build/outputs/apk/debug/app-debug.apk. Para instalar com o Genymotion ou um aparelho:

    adb install -r android/app/build/outputs/apk/debug/app-debug.apk

Para usar o SDK Android local, crie android/local.properties com sdk.dir=/caminho/do/Android/sdk (arquivo não versionado).

### Neon

1. Provisione o Postgres pelo Neon (aqui foi usado o Marketplace da Vercel).
2. Coloque a conexão em `DATABASE_URL` no `.dev.vars`.
3. Aplique as migrações:

```bash
npm run db:generate
npm run db:migrate
```

### Cloudflare

```bash
npx wrangler login
npx wrangler secret put DATABASE_URL
npx wrangler secret put FIREBASE_PROJECT_ID
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put KILO_API_KEY
npm run deploy
```

## Segurança

`.env.local` e `.dev.vars` estão no `.gitignore` e não entram no repositório. O README e os exemplos não contêm chaves, senhas ou strings de conexão reais. O Firebase web config é público por natureza; a proteção dos dados fica no token verificado pelo Worker e no escopo por UID.

## Limites desta versão

- Sem importação da planilha original.
- Sem sincronização bancária, cotações automáticas, anexos ou múltiplas moedas.
- Investimentos e metas são manuais, por escolha de produto.
- A exclusão de dados financeiros não apaga a conta Google.

---

<p align="center">
  Feito por <a href="https://github.com/fernando-ruans">Fernando Ruan</a>
</p>

# Design

<!-- impeccable:design-schema 1 -->

## Mode

Operate. A pessoa vem para concluir tarefas financeiras; clareza, consistência e leitura rápida vencem expressão decorativa.

## Visual World

Livro-caixa contemporâneo. A tela parece uma folha de razão bem impressa: papel quente, tinta escura, filetes finos, colunas alinhadas e números tabulares. O azul-petróleo da logo funciona como tinta de destaque; o laranja da marca aparece no símbolo; o terracota marca saídas e atrasos; o âmbar marca pendências. A composição é aberta, sem cercar cada bloco em cartões.

## Tokens

- Background: `#F3F0E8`; paper: `#FFFDF7`; ink: `#1B241D`; muted: `#687169`.
- Rules: `#DCD7C9`; soft rule: `#EAE6DB`; primary: `#0E4F65`; primary hover: `#093D4F`; primary wash: `#DCE8E8`; brand orange: `#EA7C32`.
- Positive: `#2E6B4A`; negative: `#A84B3E`; negative wash: `#F2DFDA`; warning: `#A56A1E`; warning wash: `#F3E6CC`.
- Radii: 2 px for fields, 4 px for sheets, 10 px only for floating dialogs. Elevation: a single border normally; dialogs get one soft shadow.
- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96 px. Content max width 1440 px.

## Typography

- Display: Fraunces Variable, weight 530–620, optical sizing on, used for the month title and the main balance only. The supplied full logo is the brand voice on the login surface; do not redraw its wordmark.
- Interface: Manrope Variable, weight 400–750. Body 15–16 px, line-height 1.55. Labels 11–12 px, uppercase only for table headers and tiny meta labels.
- All money and table numerals use `font-variant-numeric: tabular-nums lining-nums`. No monospace costume.
- Tracking: -0.025em on display; 0 on body; 0.08em on uppercase labels.

## Composition

- Desktop: 232 px left rail, main content with 32–48 px gutters. Month and primary action share one top strip. The dashboard reads as one ledger sheet, with open columns separated by rules rather than a card grid.
- Tablet: rail collapses to compact icon rail at 900 px, then to a top bar and bottom navigation in mobile.
- Mobile: 16 px gutters, sticky month strip, bottom navigation with 5 destinations and a raised “Novo lançamento” action. Tables become stacked entries with a description line and a right-aligned amount/status line.
- Headings are sentence case. No eyebrow, kicker, pill badge, decorative metric, or section number above a heading.

## Components

- Brand: use the supplied orange/teal chart mark in the rail and top bar; use the reverse logo on the teal login story. Never recreate the mark with generic icons.
- `Sheet`: the one content surface, paper with a 1 px rule and 4 px radius. Never nest sheets.
- `LedgerRow`: hairline separator, 52–64 px high, description plus quiet category, right-aligned amount and status. Paid rows are calm; pending rows carry a small amber dot; overdue rows use terracotta text.
- `Balance`: Fraunces number, label above, comparison below. The only intentionally oversized number on a screen.
- `Button`: 44 px minimum height, 2 px radius. Primary uses solid forest; secondary uses paper and a 1 px rule; destructive uses terracotta text and a confirm dialog.
- `Field`: 44 px minimum, 1 px rule, paper background, explicit label above; focus uses a 2 px forest inset ring. Errors appear under the field and set `aria-describedby`.
- `Dialog/Drawer`: right-side drawer on desktop, full-height sheet on mobile, with one visible close control and protected focus. Use for create/edit and confirmation.
- `Chart`: hairlines and quiet grids. Recharts tooltips use paper surface and ink text. Avoid glows, gradients, and rounded bar caps when a straight ledger mark communicates better.
- `Progress`: 5 px rule track; fill uses semantic color; text always states numeric progress so color is not the only signal.
- Empty state: one plain sentence explaining the next useful action and one primary button. No mascot, illustration, or decorative icon cluster.

## Motion

One authored moment: the main balance crossfades with a 6 px upward settle when the month changes, 220 ms, ease-out. Row status changes animate the dot and amount color for 160 ms. Hover and focus transitions are 120 ms. `prefers-reduced-motion` removes the settle and keeps immediate state changes.

## Iconography

Lucide outline icons at 18 px, stroke 1.5, currentColor. Navigation icons: LayoutDashboard, ReceiptText, Target, TrendingUp, SlidersHorizontal. Status uses dots and text, never emoji or Unicode glyphs.

## Surfaces

- Login: quiet split composition; brand and one sentence on the left, Google action on the paper surface. No marketing claims beyond the product's actual scope.
- Dashboard: balance, month movements, pending commitments, six-month rhythm, where money went, goals and investments as short secondary reads.
- Lançamentos: ledger table and totals, filters as text controls, one primary add action.
- Planejamento: segmented tabs for budgets, fixed bills, and installments. Budgets read as rows, not cards.
- Metas and Investimentos: direct lists with one clear action and a detail drawer. Progress and allocation are supporting evidence, not decoration.
- Ajustes: categories, export, account deletion; plain form rows.

# Identidade visual do MESA — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aplicar a identidade do manual V2 (arquivo investigativo + sobrenatural cinematográfico) no MESA inteiro, com movimento e tema por elemento, sem mudar regras, dados nem remover funções.

**Architecture:** Uma camada nova `src/brand/` carregada por último (tokens, fontes, peças, movimento) sobrescreve as variáveis `--mesa-*` existentes e restiliza as classes comuns (`.btn`, `.form-control`, `.panel`, `.tag`, `.modal-overlay`, `.tabs`…), mudando o site todo de uma vez. Depois cada área recebe CSS próprio usando só os tokens. Movimento em CSS + Web Animations API num módulo JS pequeno (`src/brand/motion.js`), sem dependências novas.

**Tech Stack:** React 19, Vite 6, CSS puro, lucide-react, node:test.

**Spec:** `docs/superpowers/specs/2026-12-09-identidade-visual-design.md`

## Global Constraints

- Paleta: Abismo `#0B0B0B`, Carvão `#1A1A1A`, Kraft `#B6A78B`, Papel `#E5DFD0`, Evidência `#8F2929`; vermelho de texto `#D2564F`.
- Elementos: Sangue `#981F32`, Morte `#555555`, Conhecimento `#C8A34F`, Energia `#873DD1`, Medo `#DADDE5`.
- Fontes: Special Elite (≥ 20 px, títulos/carimbos), IBM Plex Mono (valores/etiquetas), IBM Plex Sans (interface). WOFF2 locais em `public/assets/fonts/`, subconjunto latino, `font-display: swap`.
- Espaçamento 4/8/12/16/24/32; raios 2–6 px; borda 1 px Kraft com opacidade.
- Movimento só em resposta a ação; só `transform`/`opacity`/`filter`; `prefers-reduced-motion` desliga.
- Não alterar `src/domain/`, `src/lib/`, `supabase/`, rotas, handlers de dados. Nenhuma função ou botão some.
- Assets novos com nome versionado. `npm test`, `npm run build`, `npm run lint`, `git diff --check` a cada tarefa.

## Review Focus

- Ficha sem afinidade ou com NEX < 50%: deve ficar na paleta institucional, nunca num tema quebrado.
- Celular (360 px): menu, ficha e tabletop sem overflow horizontal e com alvos ≥ 44 px.
- Leitura: texto pequeno nunca em Special Elite nem em `#8F2929` sobre preto.
- Tabletop com muitos tokens: nada de animação contínua ou filtros pesados no mapa.
- `prefers-reduced-motion`: nenhuma animação de entrada/carimbo/manifestação roda.

---

### Task 1: Base — tokens, fontes, peças comuns e movimento

**Files:**
- Create: `src/brand/tokens.css`, `src/brand/fonts.css`, `src/brand/components.css`, `src/brand/motion.css`, `src/brand/motion.js`, `public/assets/fonts/*.woff2`, `public/assets/branding/mesa-logo-original-v1.webp`, `public/assets/branding/mesa-symbol-v1.svg`
- Modify: `src/main.jsx` (importar `src/brand/*.css` depois de `theme.css`), `index.html` (favicon, theme-color `#0B0B0B`), `src/theme.css` (remover mural da Ordem), `src/components/UI.jsx` (`Brand` com logo/símbolo)
- Test: `tests/brand-motion.test.mjs`

**Interfaces:**
- Produces: variáveis `--brand-abismo|carvao|kraft|papel|evidencia|evidencia-text`, `--el-<elemento>`, `--font-title|mono|sans`, `--space-1..6`, `--radius-sm|md`; classes `.stamp`, `.censor`, `.folder`, `.paper`, `.tape`, `.manifest` (+ `data-element`), `.reveal-enter`.
- Produces: `src/brand/motion.js` → `export function prefersReducedMotion(): boolean`, `export function stampSaved(el: Element, label = 'ARQUIVADO'): Animation|null`, `export function manifest(el: Element, element: 'sangue'|'morte'|'conhecimento'|'energia'|'medo'|'evidencia' = 'evidencia'): Animation|null` (retornam `null` com reduced motion ou sem `el.animate`).

- [ ] Teste: `manifest(null)` e `stampSaved(null)` retornam `null`; com objeto fake sem `animate` retornam `null`; com `animate` fake chamam uma vez e retornam o valor; com `matchMedia` reduzido retornam `null`.
- [ ] Rodar `node --test tests/brand-motion.test.mjs` → FAIL.
- [ ] Implementar `motion.js`; rodar → PASS.
- [ ] Baixar WOFF2 (Google Fonts, subconjunto latin) para `public/assets/fonts/`; `fonts.css` com `@font-face`.
- [ ] Tokens remapeando `--mesa-*` para a paleta; peças comuns; movimento CSS; logo e símbolo.
- [ ] `npm test && npm run build && npm run lint` → passa. Commit.

### Task 2: Entrada e menu

**Files:** Modify `src/pages/AuthPage.jsx`, `src/pages/PasswordPage.jsx`, `src/pages/InvitePage.jsx`, `src/components/Shell.jsx`; Create `src/brand/screens/entry.css`, `src/brand/screens/shell.css`.

- [ ] Login: logo original com sequência de entrada (pastas sobem, papel assenta, fitas colam) uma vez; formulário como ficha datilografada; mesmos handlers.
- [ ] Topo/menu: símbolo no celular, logo horizontal no desktop, ícones do manual, indicador ativo que desliza; menu móvel abre como gaveta de arquivo.
- [ ] Build/lint/test; commit.

### Task 3: Campanhas e biblioteca

**Files:** Modify `src/pages/Dashboard.jsx`, `src/pages/CampaignPage.jsx`, `src/pages/CampaignDeletionPage.jsx` (só classes); Create `src/brand/screens/library.css`, `src/brand/screens/campaign.css`.

- [ ] Personagens e campanhas como pastas kraft (aba, foto com clipe, etiqueta datilografada, barras vermelhas), hover abre a aba; entrar na campanha anima a pasta.
- [ ] Central da campanha com seções organizadas em divisórias; nada removido.
- [ ] Build/lint/test; commit.

### Task 4: Ficha com tema do elemento

**Files:** Modify `src/components/character/CharacterSheet.jsx` (aplicar `data-element` do `sheetAffinityTheme`), `src/components/character/RollFeedback.jsx` (chamar `manifest` em crítico), `ResourceTracker.jsx` (manifestação em dano/perda de SAN, `stampSaved` não), `SheetSaveNotices.jsx` (carimbo ao salvar); Create `src/brand/screens/sheet.css`, `src/brand/screens/sheet-elements.css`. Test: `tests/sheet-theme.test.mjs`.

- [ ] Teste `sheetAffinityTheme`: NEX 45 + sangue → `neutral`; NEX 50 + "Sangue" → `sangue`; NEX 80 sem afinidade → `neutral`; afinidade inválida → `neutral`.
- [ ] Cada elemento define `--sheet-accent`, `--sheet-paper`, `--sheet-ink`, `--sheet-bar`, `--sheet-motif` em `sheet-elements.css`.
- [ ] Ficha reorganizada como dossiê (cabeçalho com retrato e carimbo do elemento, abas como divisórias).
- [ ] Build/lint/test; commit.

### Task 5: Criações e criaturas

**Files:** Create `src/brand/screens/creations.css`; Modify só classes em `src/pages/CreationsPage.jsx`, `src/components/creatures/*`, `src/components/npcs/*`.

- [ ] Criaturas como "registro de ameaça" (tarja, carimbo), NPCs como fichas de contato. Build/lint/test; commit.

### Task 6: Tabletop, mapas, tokens e encontros

**Files:** Create `src/brand/screens/tabletop.css`; Modify só classes em `src/pages/TabletopPage.jsx`, `src/components/tabletop/*`, `src/components/encounters/*`.

- [ ] Painéis do tabletop em Carvão com bordas Kraft, janelas como folhas presas; iniciativa como fichas empilhadas; nenhuma animação contínua sobre o mapa.
- [ ] Build/lint/test; commit.

### Task 7: Verificação e entrega

- [ ] Prévia offline (`npm run preview:ficha`) + navegador em 1280 e 360 px nas telas principais; sem erros de console.
- [ ] Checar a lista de funções de cada tela contra a `main` (nenhum botão/rota sumiu).
- [ ] Deploy de Preview na Vercel e link para o Marcris; produção só com o ok dele.

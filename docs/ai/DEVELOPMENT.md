# Desenvolvimento

## Branch base

O trabalho publicado fica em branches `claude/*` encadeadas, e a `main` pode estar atrás. Antes de criar a sua:

```bash
git fetch -q origin '+refs/heads/*:refs/remotes/origin/*'
git for-each-ref --sort=-committerdate --count=3 --format='%(committerdate:short) %(refname:short) %(subject)' refs/remotes/origin
git rev-list --count origin/main..<branch mais recente>   # 0 = a main já tem tudo
```

Parta da mais recente que contém o que está no ar (o commit do deploy, em `PUBLISHING.md`). Se a `main` já tem tudo, parta dela. Não envie nada para a `main` sem o Marcris pedir.

## Testes

| Quando | Comando |
| --- | --- |
| Durante o trabalho | `npm run -s test:foco` (acha os testes que citam os arquivos alterados) |
| Por assunto | `npm run -s test:foco -- mural` |
| Fim de tarefa nível 3 ou 4 | `npm run -s test:foco -- --todos` |

- `test:foco` procura citação direta. Mudou um arquivo de `src/domain` ou `src/lib` usado por muitos? Rode a suíte inteira.
- Os testes `*-db` montam as migrações num Postgres em memória (PGlite). Nenhum acessa o Supabase real. Migração nova precisa entrar em `tests/helpers/mesa-database.mjs` e `tests/migration25-chain.test.mjs`.
- `--test-force-exit` é necessário: sem ele, os testes que abrem o Vite podem não encerrar e a suíte fica parada.
- `tabletop-browser.test.mjs` usa um Chrome instalado. Se falhar só ele, confira se a máquina tem navegador antes de investigar.

## Bancadas (app real, dados inventados, só `127.0.0.1`)

| Área | Comando |
| --- | --- |
| Início, ficha, Central | `node scripts/redesign-lab/check.mjs [filtro]`; capturas: `shots.mjs <pasta> [larguras] [filtro]` |
| Revisão das pastas e da Central | `node scripts/redesign-lab/v4.mjs` |
| Tabletop, visão, luz, salas | `node scripts/vision-lab/run.mjs`, `rooms-run.mjs`, `slide-run.mjs`, `remove-run.mjs`, `clock-run.mjs`, `ambience-run.mjs`, `combat-run.mjs` (`SO=1,4` filtra); fluidez do ambiente: `ambience-bench.mjs saida.json` |
| TV dos jogadores | `node scripts/vision-lab/presentation-run.mjs [pasta]` (mestre, TV e jogador) |
| Montar combate e pastas de criaturas | `node scripts/vision-lab/combat-mount-run.mjs [pasta]` |
| Fichas da mesa no combate, vida e arraste de tokens | `node scripts/vision-lab/tokens-combat-run.mjs [pasta]` |
| Pastas ao adicionar e a mesma criatura várias vezes | `node scripts/vision-lab/creature-copies-run.mjs [pasta]` |
| Pastas começam fechadas (Tabletop e Central) | `node scripts/vision-lab/folders-run.mjs [pasta]` |
| Painel do Mestre e busca rápida | `node scripts/vision-lab/master-panel-run.mjs [pasta]` |
| Atalhos do topo do Tabletop | `node scripts/vision-lab/topbar-run.mjs [pasta]` |
| Tabletop no celular | `node scripts/vision-lab/handheld-run.mjs [pasta]` |
| Ficha no celular deitado | `node scripts/vision-lab/wide-sheet-run.mjs [pasta]` |
| Layout da ficha | `node scripts/layout-lab/run.mjs [--so=cenário] [--saida=pasta]` |
| Bandeja de dados | `node scripts/tray-lab/run.mjs [--so=livre,pericia,ataque,mestre,mesa,faces,acessos,sons,rede,leve,celular] [--saida=pasta]`; filme: `demo.mjs` |
| Mural | `node scripts/mural-lab/run.mjs`; arrastar da barra: `carry.mjs` |
| Demonstração | `node scripts/demo-lab/flows.mjs` |
| Só a ficha, sem banco | `npm run preview:ficha` |

- Todas as bancadas da mesma família usam a mesma porta: rode uma por vez.
- Aceitam `--sem-build` para reaproveitar o último build quando o código não mudou.
- Capture só a tela alterada, uma vez por largura relevante (computador e 360 px). Não capture de novo o que não mudou.

## Consultas baratas

```bash
npm run -s outline -- src/pages/TabletopPage.jsx token   # funções com "token" e suas linhas
sed -n '1507,1559p' src/pages/TabletopPage.jsx
git grep -n "saveTabletopRow" -- src | cut -c1-200
git diff --stat
```

O `rg` lê o `.ignore` da raiz, que esconde histórico, dados gerados e binários. Use `rg --no-ignore` quando precisar deles. Dentro de um script, passe o caminho: `rg texto .`.

## Estilo

Prettier (120 colunas, sem ponto e vírgula, aspas simples) e ESLint. Comentários e textos de tela em português. Commits: `feat(tabletop): ...`, `fix(ficha): ...`, `docs: ...`.

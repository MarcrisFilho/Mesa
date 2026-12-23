# MESA — guia para o Claude

Mesa virtual privada de Ordem Paranormal RPG para um grupo de amigos (contas fixas: admin, master e player; `mestre.claude` e `jogador.claude` são para testes). Projeto caseiro, uso casual, interface em português.

**Prioridade:** segurança e dados, funcionamento, qualidade, visual, manutenção, economia de tokens. Economize trabalho repetido, nunca investigação ou teste necessário.

## Stack e arquitetura

- React 19 + Vite 6 + React Router 7 + TanStack Query, JavaScript puro (sem TypeScript), CSS próprio.
- Supabase: Auth, Postgres com RLS, Realtime, Storage privado `mesa-images`, Edge Functions. Site estático na Vercel, sem funções da Vercel.
- `src/pages` (telas) usa `src/components` (por área), que usa `src/lib` (rede, cache, geometria) e `src/domain` (regras puras, sem rede). `src/mural` é o mural. `src/brand` é a identidade visual.
- O servidor decide: escrita sensível passa por função SQL (`rpc`) ou Edge Function, com conferência de papel, dono e revisão.

## O que ler, e quando

Leia só o que a tarefa pede:

| Precisa de | Leia |
| --- | --- |
| Achar onde algo fica | `docs/ai/PROJECT_MAP.md` |
| Escolher a branch base, testar, abrir uma bancada local | `docs/ai/DEVELOPMENT.md` |
| Publicar no site | `docs/ai/PUBLISHING.md` |
| Mexer em rede, banco, Storage, Realtime, login, Edge Function ou migração | `AGENTS.md` e `docs/ai/modules/data.md` |
| Mexer no Tabletop, em cenas, combate, visão ou luz | `docs/ai/modules/tabletop.md` |
| Mexer na ficha, rolagens, inventário, rituais ou evolução | `docs/ai/modules/character-sheet.md` |
| Mexer em CSS ou visual | `docs/ai/modules/design-system.md` |

`docs/arquivo/` e os relatórios por etapa são histórico: abra só para uma dúvida sobre o passado.

## Regras críticas

- Nunca coloque secret key ou `service_role` em `VITE_*` nem no frontend. O repositório é público: nada de senha, e-mail ou dado pessoal em arquivo.
- Preserve RLS, autorização no servidor, sigilo do que o mestre esconde e as otimizações de cache e de egress.
- Migração, Edge Function e deploy em produção: só com autorização do Marcris. Nunca edite uma migração já publicada; crie outra.
- Não teste na campanha real. Use as bancadas locais.
- Ao trocar uma imagem de `public/assets/(backgrounds|sheet|branding|pasta)`, mude o nome ou o `?v=` (cache de 7 dias).

## Como localizar e editar

1. Consulte o mapa. Depois busque por símbolo com limite: `git grep -n "nome" -- src | cut -c1-200 | head -40`, ou `rg` (já ignora o que é gerado).
2. Arquivo com mais de 600 linhas: peça o índice (`npm run -s outline -- arquivo [filtro]`) e leia só os intervalos. `TabletopPage.jsx` inteiro custa cerca de 45 mil tokens; o índice, menos de 2 mil.
3. Junte buscas e leituras independentes numa chamada só: cada chamada relê todo o contexto.
4. Edite no lugar. Não reescreva um arquivo inteiro por uma mudança pequena, nem releia o que já está no contexto.
5. Se houver dependência ou risco de regressão, amplie a investigação até entender. Isso não é desperdício.

Saídas que não devem entrar no contexto: arquivo minificado do `dist` ou do site no ar, lista completa de variáveis da Vercel, log inteiro de build ou teste, JSON grande. Grave em `/tmp` e filtre com `grep`, `tail` ou `cut -c`.

## Nível de trabalho

| Nível | Exemplos | O que fazer |
| --- | --- | --- |
| 1. Simples | texto, cor, espaço, tamanho | Localizar, editar, lint do arquivo, 1 captura se mudou o visual. Sem plano nem relatório. |
| 2. Média | componente, interação, correção | Ler o módulo e quem o usa, plano curto, `npm run test:foco`, conferir na bancada. |
| 3. Complexa | função nova, combate, visão, tempo real, refatoração central | Análise de dependências, plano técnico, suíte completa, bancada com mestre e jogador, atualizar `docs/ai`. |
| 4. Crítica | login, RLS, migração, persistência, risco de perder dados | Tudo do nível 3, mais `AGENTS.md`, rollback pronto, teste de permissão negada. Aqui a economia não conta. |

Na dúvida entre dois níveis, use o maior. Skills de processo (brainstorming, TDD, planos, revisão) valem para os níveis 3 e 4; nos níveis 1 e 2 siga a tabela. Agentes auxiliares só quando o Marcris pedir.

## Comandos

```bash
npm ci
npm run dev                      # precisa de .env.local
npm run -s test:foco             # testes ligados aos arquivos alterados (ou: -- termo1 termo2)
npm run -s test:foco -- --todos  # suíte inteira, cerca de 1 min, só falhas e resumo
npm run lint -- --quiet          # só erros
npm run build 2>&1 | tail -3
```

## Antes de entregar

- Níveis 1 e 2: lint, build e testes de foco. Níveis 3 e 4: também a suíte inteira, uma vez, no fim. Não repita o que já passou sem mudança de arquivo.
- Se mexeu em rede, diga em uma linha o **impacto de recursos**.
- Atualize `docs/ai` só se mudou arquitetura, fluxo de dados, responsabilidade de arquivo, regra de negócio importante ou dependência. Descreva o estado atual, sem histórico.
- Resposta curta: o que mudou, o que foi validado, o que falta. Sem repetir o pedido nem colar código.

## Contexto e continuidade

- Uma conversa por assunto. Assunto novo pede conversa nova, que custa menos do que retomar uma longa depois de uma hora parada.
- Ao compactar, preserve: objetivo, branch, arquivos alterados, decisões, testes já aprovados, pendências e próxima ação.
- Só escreva um resumo de passagem (com esses mesmos itens, até 20 linhas) quando o trabalho for mesmo continuar em outra conversa.

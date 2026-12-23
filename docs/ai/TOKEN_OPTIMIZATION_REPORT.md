# Relatório: consumo de tokens no desenvolvimento do MESA

23/12/2026. Leitura sob demanda; nenhuma sessão carrega este arquivo. Marcas: **[M]** medido, **[E]** estimado, **[P]** projeção, **[I]** indisponível.

## 1. Diagnóstico

O consumo de uma tarefa tem três partes de peso diferente. Nas cinco conversas recentes que pude ler (apagar, duplicar e animar tokens, aba de tokens da ficha, lanternas), a preços de tabela da API, por milhão de tokens: leitura de cache US$ 0,20, gravação de cache US$ 8, saída US$ 20 **[M, preços deduzidos dos totais registrados]**.

| Parte | Tokens nas 5 conversas | Parte do custo |
| --- | --- | --- |
| Gravação de cache (tudo que entra de novo no contexto) | 1,52 milhão | 52% |
| Leitura de cache (o contexto relido a cada chamada) | 36,0 milhões | 31% |
| Saída (respostas, código e raciocínio) | 0,19 milhão | 16% |

O 1,1 bilhão de leitura de cache do painel impressiona, mas um token novo lido de um arquivo custa o mesmo que 40 relidos. O alvo principal é **o que entra no contexto**; o segundo, **quantas chamadas** o releem. O peso exato no limite da assinatura não é público **[I]**; os preços da API servem como aproximação.

## 2. Fontes de desperdício

| # | Problema | Evidência | Impacto | Frequência | Risco de corrigir |
| --- | --- | --- | --- | --- | --- |
| 1 | Contexto inicial de cerca de 94 mil tokens antes de abrir um arquivo | 93.782, 93.893 e 94.301 nas três conversas cuja abertura foi registrada **[M]**. O CLAUDE.md e o AGENTS.md eram 1,3 mil deles **[E]**; o resto é da plataforma, dos plugins, conectores e skills | Alto | Toda conversa | Baixo, mas é na conta |
| 2 | Conversa longa retomada depois do cache vencer | Na de identidade visual, uma retomada regravou 348 mil tokens de uma vez **[M]** | Alto | Conversas longas | Baixo (hábito) |
| 3 | `npm test` não terminava | Parado há mais de 10 minutos nesta auditoria, por um arquivo que não encerra; três documentos ou conversas já registravam o problema e o contornavam **[M]** | Alto | Toda validação completa | Baixo |
| 4 | Publicação redescoberta a cada conversa | As 5 criaram o deploy, viram que o domínio não mudou e só então promoveram. Em duas com o trecho completo, a etapa custou 21% e 23% da conversa **[M]** | Alto | Quase toda tarefa | Baixo |
| 5 | Resultado gigante no contexto | JavaScript minificado do site (46 mil caracteres) e lista completa de variáveis da Vercel (37 mil, que ocuparam 28 mil tokens) **[M]** | Médio | Algumas | Baixo |
| 6 | Leitura larga de arquivos grandes | Para apagar um token: 121 mil caracteres lidos em 13 comandos, a maior parte de `TabletopPage.jsx` (148 mil caracteres) **[M]** | Alto | Tarefas do Tabletop e da ficha | Baixo com índice; alto se dividir o arquivo |
| 7 | `main` 50 commits atrás do que está no ar | Clonar o repositório traz código de 14/12 e instruções velhas; cada conversa procura a base **[M]** | Médio | Toda conversa | Decisão do Marcris |
| 8 | Documentação misturada com histórico | 2,3 MB em `docs`, sem índice; relatórios de até 188 mil caracteres **[M]** | Médio | Buscas amplas | Baixo |
| 9 | Lint não via componente sem import | Um erro desses só apareceria ao abrir a tela **[M]** | Médio | Refatorações | Baixo |
| 10 | Código morto e tela grande na Central | 4 componentes sem uso desde a reforma da Central; `CampaignPage.jsx` com 77 mil caracteres **[M]** | Baixo | Tarefas da Central | Baixo |

**Hipóteses, não comprovadas:** processamento repetido de imagens e planos longos nas conversas antigas. Os históricos do Mural e das Salas não estavam mais acessíveis, e do restante li só o trecho final. Agentes auxiliares não foram usados nas conversas em que há esse registro **[M]**, portanto não são causa ali.

**Verificado e sem problema:** não há Base64 em código de `src`; `node_modules` e `dist` já estão fora do Git; não há arquivo idêntico duplicado em `src`.

## 3. O que foi implementado

- **CLAUDE.md** reescrito como ponto de entrada: tabela do que ler por assunto, regras críticas, como localizar, quatro níveis de trabalho, validação e continuidade. Não importa mais o `AGENTS.md`, que passou a ser lido só em tarefas de rede e banco.
- **`docs/ai`**: mapa, desenvolvimento, publicação e quatro módulos (dados, Tabletop, ficha, visual). Mural e visão continuam nos documentos que já tinham.
- **`npm test`** termina sempre (`--test-force-exit`, opção oficial do Node).
- **`npm run test:foco`**: roda os testes que citam os arquivos alterados e mostra só falhas e resumo.
- **`npm run outline`**: índice de funções e seções de um arquivo, com linhas.
- **`.ignore`**: o `rg` pula histórico, dados gerados e binários. **`.claude/settings.json`** do projeto impede abrir o `dist` e dois arquivos gerados de medição. Nada disso afeta build, testes ou deploy.
- **Lint** agora acusa componente sem import (`react/jsx-no-undef`).
- **Central do Mestre**: painel inicial, segredo e histórico saíram para `src/pages/campaign`; quatro componentes sem uso foram removidos.
- **Teste de manutenção**: `tests/ai-docs.test.mjs` falha se um caminho citado em `docs/ai` deixar de existir ou se o CLAUDE.md passar de 150 linhas.

**Criados:** `docs/ai/` (8 arquivos), `scripts/ai/` (3), `src/pages/campaign/` (4), `tests/ai-docs.test.mjs`, `tests/ai-tools.test.mjs`, `.ignore`, `.claude/settings.json`. **Modificados:** `CLAUDE.md`, `AGENTS.md`, `package.json`, `eslint.config.js`, `src/pages/CampaignPage.jsx`.

## 4. Antes e depois

| Indicador | Antes | Depois | Mudança |
| --- | --- | --- | --- |
| Instruções do repositório carregadas sempre **[M]** | 4.714 caracteres | 5.590 | +19% |
| Suíte completa **[M]** | não terminava (mais de 10 min) | 66 s | termina |
| Saída da suíte completa **[M]** | 141.847 caracteres | 117 | -99,9% |
| Conhecer a estrutura de `TabletopPage.jsx` **[M]** | 148.070 caracteres | 4.567 (índice) | -97% |
| `CampaignPage.jsx` **[M]** | 77.461 caracteres | 58.890 | -24% |
| Busca por "egress" com `rg` **[M]** | 54.208 caracteres | 9.473 | -83% |
| Busca por "tabletop" com `rg` **[M]** | 480.751 caracteres | 382.606 | -20% |
| Passos para publicar só o site **[E]** | 7 a 10 chamadas | cerca de 5 | -30% a -50% |

As instruções fixas **cresceram** cerca de 250 tokens **[E]**, 0,3% do contexto inicial. É a troca feita para evitar leituras de dezenas de milhares.

### Tarefas representativas (caracteres) [M]

Exercício feito por mim, que já conhecia o código. "Busca ampla" repete o estilo de busca das conversas anteriores; "arquivos inteiros" é o teto. "Novo" soma guia, busca dirigida e trecho.

| Tarefa | Busca ampla | Arquivos inteiros | Novo | Resposta |
| --- | --- | --- | --- | --- |
| 1. CSS de um botão da ficha | 57.308 | 167.368 | 4.626 | `src/brand/screens/sheet.css:393` |
| 2. Movimento de tokens | 28.070 | 155.329 | 7.981 | `commit` em `useTokenGestures.js` |
| 3. Controle de iniciativa | 47.743 | 55.261 | 5.695 | `EncounterInitiatives.jsx`, `orderInitiatives` |
| 4. Sincronização de cenas | 24.102 | 153.454 | 8.805 | `src/lib/tabletop-scene-sync.js` |
| 5. Importação de Homebrew | 47.544 | 39.646 | 6.472 | `src/domain/homebrew-import.js` |
| 6. Persistência do mural | 4.706 | 43.321 | 12.068 | `src/mural/store.js` (`case_apply`, `case_sync`) |

Na tarefa 6 a busca ampla devolve menos texto do que o caminho novo, que já inclui ler o arquivo inteiro da resposta.

## 5. Economia esperada

- **Só com o repositório: 10% a 20% por tarefa equivalente [P].** Vem de publicação (a etapa pesa pouco mais de 20% e deve cair a cerca de metade) e de leitura de código (perto de 12% do custo na conversa de apagar tokens).
- **Com os ajustes da seção 8: 20% a 35% [P].** Depende de quanto do contexto inicial vier de plugins e conectores, que não consegui medir separadamente **[I]**.
- A meta de 30% a 50% **não foi comprovada**. Para conferir, compare o custo das próximas cinco tarefas pequenas com estas: US$ 2,39, 3,97, 4,59, 3,63 e 8,60, a preços de tabela.

Menos texto lido não vira a mesma porcentagem no limite da assinatura: contexto inicial, raciocínio e escrita de código continuam existindo.

## 6. Validações

- Suíte: 652 testes passaram, nenhum falhou (648 antes, mais 4 novos). Lint sem erros. Build concluído.
- Central comparada no navegador, antes e depois, com dados inventados: HTML idêntico em Visão geral, Histórico, Criaturas (com segredo aberto), Personagens e Configurações.
- Bancada `v4.mjs`: as 12 checagens de início, ficha e Central passaram, inclusive em 360 px.
- Na primeira divisão da Central esqueci imports, e o painel inicial não abria. A bancada pegou, foi corrigido, e a nova regra de lint cobre esse tipo de erro.
- Não testado: Supabase real e site publicado. Nada foi publicado, e banco, migrações e Edge Functions não mudaram.

## 7. Riscos restantes

- O ganho só vale para conversas que recebem estes arquivos: enquanto a `main` não for atualizada, um clone novo traz as instruções antigas.
- `test:foco` acha citação direta, não dependência indireta. Por isso a suíte inteira continua obrigatória nos níveis 3 e 4.
- `--test-force-exit` encerra o processo mesmo com recurso aberto; um vazamento desse tipo num teste não aparece mais como travamento.
- O índice lê a indentação do Prettier: em arquivo fora do padrão, pode omitir funções.

## 8. Ajustes na conta (só o Marcris pode fazer)

1. **Plugins e conectores:** desligue, para o projeto Mesa, o que ele não usa. Candidatos: Figma, Canva e a coleção de design. O plugin da Vercel injeta novidades da plataforma no início, e o Superpowers pede uma skill de processo antes de cada resposta. O conector da Vercel é necessário para publicar.
2. **Skills pessoais:** retire as que não usa. Nomes e descrições entram em toda conversa.
3. **Uma conversa por assunto.** Depois de cerca de uma hora parada, prefira abrir outra a retomar uma longa.
4. **Esforço:** use um nível menor para textos, cores e espaços.
5. No terminal, `/context` mostra o que ocupa o contexto e `/usage` mostra o consumo por plugin, skill e conector. Referência: [Manage costs effectively](https://code.claude.com/docs/en/costs).

## 9. Próximos passos recomendados

**Dividir `TabletopPage.jsx`** (não executado, risco alto). Benefício: tarefas do mapa param de depender de um arquivo de 148 mil caracteres. Ordem, uma por vez e cada uma com a suíte e a `vision-lab`:

1. Funções puras do topo para `src/lib`.
2. `createScene` a `duplicateScene`, mais pastas, num hook `useSceneActions`.
3. `addToken` a `chooseMyToken` num hook `useTokenActions`.
4. Barras laterais e modais em componentes.
5. Carga e tempo real (`load`, `refreshScene`, canais) por último, só se ainda valer a pena.

Risco: ordem dos efeitos, estado velho em closures e novas renderizações durante o arrasto. Reversão: um commit por etapa.

**Não recomendado:** dividir o CSS da ficha. A cascata depende da ordem e a busca por classe já resolve.

**Outros:** mover a pasta `tmp/` (4 arquivos no Git) para fora do repositório e unificar os sete ajudantes `result` repetidos quando cada arquivo for alterado.

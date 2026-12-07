# Painel do Mestre V2

## Versão usada

A worktree está em `C:\Users\Usuario\.codex\worktrees\mesa-sobreviventes-tokens\MESA`. A revisão de partida e a `main` remota eram `e202764ca9fa24a11b41bac7299f526243907dcb`. O domínio oficial apontava para o deploy de produção `dpl_BfPpgzP4TD23xGEerAMZSZfvNUe4`, em estado Ready.

A consulta ao histórico do projeto Supabase `vksrkkaeeeadhvikohyl` confirmou as migrações `20261210125000_survivor_special_training.sql` e `20261210126000_campaign_character_token_variants.sql`. As Edge Functions `character-progression` v21 e `character-token-image` v1 estão ativas. A atualização V2 precisa de uma migração aditiva, `20261210127000_tabletop_master_panel_v2.sql`. A aplicação continua usando as Edge Functions já publicadas.

## Painel do Mestre

A interface anterior dividia as ações do mestre entre a barra lateral, a ficha e uma seção com um seletor nativo de jogadores. A janela atual reúne Cena, Personagens, Combate e Dados. Abre sobre a mesa, pode ser arrastada pelo cabeçalho, mantém a aba e a seleção ao reabrir e tem rolagem interna. As dimensões se adaptam à tela. As ferramentas dos jogadores e a janela compartilhada de acompanhamento de combate continuam disponíveis.

- **Cena.** Reutiliza `SceneList`, o editor e as operações de criar, duplicar, ordenar, ativar e excluir. A mesma área reúne mapas, câmera e ferramentas de ocultação.
- **Personagens.** Cards organizados por tipo, busca, retratos compactos e atalhos de localização e remoção. O vínculo distingue o personagem da instância. A consulta anterior exibia “Jogador indisponível” quando não encontrava a conta vinculada. O painel mostra os dados do vínculo e omite o nome do jogador quando a conta não fornece um nome. Entidades homônimas continuam separadas e recebem um identificador quando aparecem juntas. O histórico e as fichas são preservados ao remover uma instância.
- **Geral.** PV, PE e SAN usam o mesmo `ResourceTracker`, o coordenador de escrita da ficha e a Edge `game-action`. A criatura usa a ficha de campanha e apresenta PV. Os PV de instâncias independentes de criaturas em um encontro continuam no painel compartilhado do combate, pois um token de cena não identifica uma dessas instâncias. NPCs narrativos e tokens livres têm as ações aplicáveis à instância do mapa.
- **Tokens.** O catálogo de jogadores mostra Base, Combate, Caído, galeria legada e variantes de campanha criadas pelos jogadores ou pelo mestre. A seleção legada é gravada no vínculo da campanha. Disponibilidade e aparência atual usam a projeção autorizada da campanha. O original pessoal continua com suas próprias mídias, e uma variante secreta usada em um token visível pode ser renderizada enquanto esse token estiver autorizado no mapa. O catálogo, o Storage e a Edge existentes continuam aplicando os respectivos controles de acesso.
- **Combate individual.** Reutiliza `CombatPanel`, `ContentPanel`, `CreatureSheet`, `DicePanel` e `RollToast` para ataques, dano, rituais, equipamentos, habilidades e histórico. O botão de ficha abre `TabletopSheetWindow`, inclusive para a evolução de Sobreviventes.
- **Combate geral e Dados.** `EncounterPlanner` e `TabletopEncounter` mantêm preparação, equipes, participantes, iniciativas, status, início e encerramento. A rodada e o avanço do turno ficam no painel do mestre e seguem a ordem de iniciativa. O servidor usa a revisão do encontro para rejeitar operações concorrentes desatualizadas. A ferramenta de dados reutiliza o mesmo painel e histórico da mesa.

## Tokens caídos

A regra `.tt-token-art.tt-down` aplicava `grayscale(1)` e `opacity: .7` no elemento que contém a imagem do token. A regra foi removida. A condição continua disponível no combate e nos indicadores de status. Efeitos de ocultação, seleção e marcação continuam nos respectivos fluxos.

A precedência efetiva é **Caído autorizado** ao cair, seguido pelo fallback legado da ficha quando essa imagem falta ou está secreta. Ao recuperar, **Combate autorizado** prevalece quando o estado de combate da ficha está ativo. Fora disso, volta a escolha de campanha ou a aparência autorizada da ficha. A aparência escolhida pode ficar em espera durante uma condição automática. A troca preserva o ID, o vínculo e as transformações do token.

## Impacto de recursos

| Ação medida na fixture local | Antes | V2 |
| --- | --- | --- |
| Abrir o gerenciamento de um jogador, abrir o catálogo e mudar três disponibilidades inativas | 1 RPC de nomes, 4 leituras de catálogo e 3 escritas | 1 consulta de nomes na primeira visita à seção, 4 leituras de catálogo e 3 escritas. Nomes reutilizados por 15 s no cache da campanha |
| Abrir catálogo textual e alterar as disponibilidades inativas | 0 chamadas ao Storage, imagens ou assinaturas | 0 chamadas ao Storage, à Edge de mídia, assinaturas ou downloads de variantes |
| Fechar e reabrir o painel na lista de personagens | Painel lateral fixo | 0 novas leituras de instâncias e 0 crescimento de canais Realtime |
| Alterar PV, PE e SAN | Escrita granular a partir da ficha | O mesmo caminho de escrita por ação e 0 recargas completas de instâncias da cena no roteiro |
| Adicionar instância | Inserção seguida de leitura completa da cena | Inserção retorna a instância, aplicada diretamente à cena local |
| Trocar aparência | Variante de campanha aplicada à instância | O mesmo fluxo para variantes e uma RPC equivalente para a galeria legada. Mesmo ID e transformações |
| Avançar turno | O combate V2 expunha a ordem, e o comando de turno legado estava desabilitado | Uma RPC e uma escrita na linha do encontro. A resposta contém só a revisão, a rodada e a posição do turno. O canal Realtime do mestre é reaproveitado |
| Largura do mapa em 1366 × 768 / 1920 × 1080 | 726 px / 1280 px | 1046 px / 1600 px, estáveis com a janela aberta ou fechada |

O navegador usa os retratos em miniatura e os caches existentes. A seção de tokens escuta somente o catálogo em uso. A seção individual de Geral ou Combate usa a inscrição normal da ficha selecionada. A inscrição se encerra ao sair dessa área, e o pop-up da ficha usa a inscrição própria quando aberto. A fixture mede as chamadas do aplicativo e os caminhos de cache. A transferência faturada e as latências do Supabase hospedado não foram medidas.

## Homologação

O Chromium executa o bundle real do Tabletop com duas abas autenticadas na fixture local, representando mestre e jogador. O PostgreSQL local aplica a cadeia de migrações e testa autorização e persistência. O roteiro de navegador cobre cenas, regiões ocultas, arraste, seleção, adição, remoção, recursos, combates, ataques, rituais, catálogo, ficha e evolução. As imagens foram capturadas com a aplicação em execução e incluem mapa, retratos e tokens sintéticos.

A regressão final passou com **426 testes**, zero falhas e zero testes ignorados. O build de produção e `git diff --check` passaram. A execução com captura de tela passou nas duas resoluções. Os cinco blocos PowerShell foram validados pelo parser e as 36 capturas abaixo foram conferidas no disco. O dry-run do Supabase confirmou somente a migração V2.

Pendente no ambiente hospedado, conferir login das duas contas, propagação do Realtime, edição de recursos, atualização dos cartões de combate, disponibilidade de mídia e as autorizações de Storage e CORS em um encontro de homologação.

A janela tem tamanho adaptativo e deslocamento pelo cabeçalho. O ajuste manual de largura e altura fica fora desta versão.

## Capturas em Chromium

| Cenário | 1366 × 768 | 1920 × 1080 |
| --- | --- | --- |
| Tabletop fechado | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-01-tabletop-fechado.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-01-tabletop-fechado.png) |
| Painel aberto | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-02-painel-aberto.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-02-painel-aberto.png) |
| Entidades na cena | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-03-entidades-da-cena.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-03-entidades-da-cena.png) |
| Adição de entidades | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-04-adicionar-entidades.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-04-adicionar-entidades.png) |
| Controle individual | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-05-controle-individual.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-05-controle-individual.png) |
| Geral com PV, PE e SAN | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-06-geral-recursos.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-06-geral-recursos.png) |
| Tokens e disponibilidade | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-07-tokens-textuais.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-07-tokens-textuais.png) |
| Ataques | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-08-combate-individual.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-08-combate-individual.png) |
| Rituais de Ocultista | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-08b-rituais-ocultista.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-08b-rituais-ocultista.png) |
| Planejamento de combate | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-09-gerenciamento-de-combate.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-09-gerenciamento-de-combate.png) |
| Combate em andamento | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-09a-combate-ativo.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-09a-combate-ativo.png) |
| Cenas | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-10-gerenciamento-de-cenas.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-10-gerenciamento-de-cenas.png) |
| Antes de atingir 0 PV | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-11-antes-de-zero-pv.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-11-antes-de-zero-pv.png) |
| Token Caído em cores | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-12-token-caido-colorido.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-12-token-caido-colorido.png) |
| Ocultação para o mestre | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-mestre-ocultacao.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-mestre-ocultacao.png) |
| Ocultação para o jogador | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-jogador-ocultacao.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-jogador-ocultacao.png) |
| Pop-up da ficha | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-ficha.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-ficha.png) |
| Evolução de Sobrevivente | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1366x768-evolucao.png) | [Captura](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v2/1920x1080-evolucao.png) |

## Arquivos

- Janela e gestão de entidades em `src/components/tabletop/MasterWindow.jsx`, `master-window.css`, `MasterResource.jsx` e `TabletopMasterPanel.jsx`.
- Integração da mesa em `src/pages/TabletopPage.jsx` e `tabletop.css`.
- Reutilização de ficha e combate em `CharacterSheet.jsx`, `ResourceTracker.jsx`, `CreatureSheet.jsx`, `TabletopEncounter.jsx` e `EncounterPlanner.jsx`, nas respectivas pastas de `src/components`.
- Catálogo em `CharacterTokenVariants.jsx`, `character-token-variants.css`, `useCharacterTokenCatalogue.js` e `src/lib/character-token-variants.js`.
- Migração em `supabase/migrations/20261210127000_tabletop_master_panel_v2.sql`.
- Testes em `tests/migration25-chain.test.mjs`, `tabletop-ux.test.mjs`, `tabletop-browser.test.mjs` e `visual/homologacao-supabase.js`.
- O diff de `.gitignore` já existia na worktree antes da V2.

## Publicação manual em PowerShell

### 1. Conferir worktree, testes, produção e plano do banco

Execute os blocos na mesma sessão PowerShell. Guarde o ID imutável que estiver no domínio oficial antes de publicar. Atualize `$mesaStable` se outro deploy tiver sido promovido depois da conferência registrada neste relatório.

```powershell
$mesaWorktree = 'C:\Users\Usuario\.codex\worktrees\mesa-sobreviventes-tokens\MESA'
$mesaRef = 'vksrkkaeeeadhvikohyl'
$mesaScope = 'marcrisfilhos-projects'
$mesaDomain = 'https://mesa-pi-lilac.vercel.app'
$mesaStable = 'dpl_BfPpgzP4TD23xGEerAMZSZfvNUe4'
$mesaExpectedMigration = '20261210127000_tabletop_master_panel_v2.sql'

Set-Location -LiteralPath $mesaWorktree -ErrorAction Stop
git status --short
if ($LASTEXITCODE -ne 0) { throw 'Falha ao conferir a worktree.' }
git diff --check
if ($LASTEXITCODE -ne 0) { throw 'O diff precisa de revisão.' }
node --test --test-concurrency=6 tests/*.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'A regressão falhou.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'O build falhou.' }
npx.cmd vercel inspect $mesaDomain --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha ao identificar o deploy estável.' }
npx.cmd --yes supabase@3.4.0 migration list "--remote=$mesaRef"
if ($LASTEXITCODE -ne 0) { throw 'Falha ao conferir o histórico do banco.' }
$mesaPlan = npx.cmd --yes supabase@3.4.0 db push --dry-run --skip-vault "--remote=$mesaRef" --output-format json
if ($LASTEXITCODE -ne 0) { throw 'O plano de migração falhou.' }
$mesaPending = @(($mesaPlan -join "`n" | ConvertFrom-Json -ErrorAction Stop).migrations)
if ($mesaPending.Count -ne 1 -or $mesaPending[0] -ne $mesaExpectedMigration) { throw 'O plano remoto difere da migração V2 prevista.' }
$mesaPending
```

### 2. Aplicar a migração e conferir o histórico

```powershell
Set-Location -LiteralPath $mesaWorktree -ErrorAction Stop
$mesaPlan = npx.cmd --yes supabase@3.4.0 db push --dry-run --skip-vault "--remote=$mesaRef" --output-format json
if ($LASTEXITCODE -ne 0) { throw 'Falha ao reconfirmar o plano antes da aplicação.' }
$mesaPending = @(($mesaPlan -join "`n" | ConvertFrom-Json -ErrorAction Stop).migrations)
if ($mesaPending.Count -ne 1 -or $mesaPending[0] -ne $mesaExpectedMigration) { throw 'O plano mudou. Confira o histórico antes de aplicar.' }
npx.cmd --yes supabase@3.4.0 db push --skip-vault "--remote=$mesaRef"
if ($LASTEXITCODE -ne 0) { throw 'A aplicação da migração falhou.' }
$mesaHistory = npx.cmd --yes supabase@3.4.0 migration list "--remote=$mesaRef" --output-format json
if ($LASTEXITCODE -ne 0) { throw 'Falha ao verificar a migração aplicada.' }
$mesaVersions = ($mesaHistory -join "`n" | ConvertFrom-Json -ErrorAction Stop).migrations
if (-not ($mesaVersions | Where-Object { $_.local -eq '20261210127000' -and $_.remote -eq '20261210127000' })) { throw 'A versão V2 ainda não consta no histórico remoto.' }
```

### 3. Gerar e inspecionar o candidato mantendo o domínio no estável

A configuração Production do projeto Vercel fornece as variáveis atuais e as flags de persistência. O candidato usa essa configuração. Caso a origem imutável exija autorização adicional para as Edge Functions, confira o candidato sem alterar CORS ou flags de produção e execute a homologação autenticada no domínio oficial durante a janela de promoção, com rollback disponível.

```powershell
Set-Location -LiteralPath $mesaWorktree -ErrorAction Stop
npx.cmd vercel link --project mesa --scope $mesaScope --yes
if ($LASTEXITCODE -ne 0) { throw 'Falha ao vincular o projeto Vercel.' }
$mesaOutput = npx.cmd vercel deploy --prod --skip-domain --scope $mesaScope --yes
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar o candidato.' }
$mesaCandidate = @($mesaOutput | Where-Object { $_ -match '^https://[a-z0-9.-]+\.vercel\.app/?$' } | Select-Object -Last 1)
if ($mesaCandidate.Count -ne 1) { throw 'Identifique a URL imutável do candidato antes de continuar.' }
$mesaCandidate = $mesaCandidate[0].Trim()
npx.cmd vercel inspect $mesaCandidate --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha ao verificar o candidato.' }
```

### 4. Promover na janela de publicação

Confirme que o candidato está Ready e compare seu ID imutável com o ID apontado pelo domínio oficial após a promoção. Execute a homologação autenticada prevista acima.

```powershell
npx.cmd vercel promote $mesaCandidate --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha ao promover o candidato.' }
npx.cmd vercel inspect $mesaDomain --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha ao conferir o domínio depois da promoção.' }
```

### Rollback

Volte o domínio ao deploy estável registrado na etapa 1. A migração é aditiva e continua instalada. Seleções e rodadas já gravadas permanecem disponíveis para a V2 quando republicada. A investigação ou eventual compensação de dados deve usar os registros existentes. As Edge Functions permanecem nas versões publicadas.

```powershell
if (-not $mesaStable) { throw 'Informe o ID imutável do deploy anterior.' }
npx.cmd vercel rollback $mesaStable --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha ao restaurar o deploy estável.' }
npx.cmd vercel inspect $mesaDomain --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha ao conferir o domínio depois do rollback.' }
```

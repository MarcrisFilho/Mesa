# MESA · Painel do Mestre V2.1

A preparação está na worktree [MESA](C:/Users/Usuario/.codex/worktrees/mesa-sobreviventes-tokens/MESA), branch `codex/mesa-sobreviventes-tokens`. A base local, a referência `origin/main` e a consulta direta ao GitHub coincidiram em `9023602b7899b9f9cb0fd122f33de86c15debb8d`. Em 7 de dezembro de 2026, o domínio oficial apontava para o deploy Vercel `dpl_ApBRPiAVUw5vp4pqMKeTsrKtv3XF`, em estado Ready. Os bundles públicos continham os controles e a RPC de rodada da V2. A inspeção do deploy não trouxe SHA de origem. [Domínio oficial](https://mesa-pi-lilac.vercel.app) · [Deploy anterior](https://mesa-47hwafrnd-marcrisfilhos-projects.vercel.app)

## 1. Notificações rotineiras

O assinante global de alterações de recurso transformava cada evento em uma notificação fixa e também consultava o histórico ao entrar. A V2.1 remove essa montagem, mantém a atualização em tempo real dos valores nos próprios componentes e usa o canal da campanha para pontuar o histórico quando aberto. O Tabletop mostra falhas no seu próprio contexto e a ficha mantém os avisos de falha de gravação. Resultados de dados, ataques, danos e rituais, histórico e confirmações destrutivas seguem pelos fluxos do RPG.

## 2. Aparências de personagens, NPCs e criaturas

O catálogo da V2 era montado a partir da configuração de personagem de jogador. A central agora consulta as imagens efetivamente cadastradas na ficha ou no token selecionado e combina a galeria legada, os estados Base, Combate e Caído e as variantes pessoais ou de campanha aplicáveis. NPCs e criaturas podem usar seus próprios assets, inclusive `creature_v1.tokenId`. As linhas mostram o nome cadastrado, disponibilidade para o jogador quando aplicável e o estado ativo. Uma variante secreta pode ser escolhida pelo mestre. Enquanto está aplicada e seu token está revelado, o jogador vê a aparência empregada no mapa e a permissão continua limitada àquele uso.

A seleção manual tem prioridade na instância. **Restaurar automático** remove essa escolha e retoma as regras da ficha e da campanha. Nesse modo, Caído tem prioridade ao chegar a 0 PV quando está disponível. Caso falte, o renderizador usa a aparência elegível existente. Ao recuperar PV, volta a aparência normal de campanha, incluindo Combate ou a variante ativa conforme o contexto. O mapa preserva ID, posição, escala, rotação e inversão. A renderização de Caído usa as cores originais.

## 3. Estabilidade do mapa ao recuperar foco

O efeito de `PrivateImage` reiniciava o carregamento e limpava a imagem na transição para segundo plano. Ao retornar, a imagem reaparecia por cache. A V2.1 mantém a imagem autorizada e seu lease montados durante a revalidação. A autorização negada, a sessão efetivamente expirada e uma invalidação confirmada continuam retirando o acesso. Uma falha de transporte durante a verificação conserva o lease válido. Mudanças legítimas de cena retomam a leitura autorizada.

## 4. Personagens em múltiplas cenas

Uma restrição única em `campaign_character_id` impedia a segunda instância. Agora a unicidade é por cena e vínculo. IDs, transformações e aparência manual pertencem à instância. PV, PE, SAN e outros dados de ficha permanecem no vínculo de origem. NPCs e criaturas ligados seguem a mesma regra. Objetos e tokens independentes continuam usando instâncias próprias. O modelo de uma cena ativa por campanha mantém a autorização e a sincronização dos jogadores.

## 5. Barras laterais do Tabletop

As ferramentas do mestre ficaram agrupadas por mapa, cena e controle de entidades. Na visão do jogador, as ferramentas liberadas incluem dados, combate e o próprio personagem. As duas resoluções demonstraram o agrupamento e a rolagem dentro dos painéis. A área útil do mapa ficou em 1046 px no ensaio de 1366 px e 1600 px no de 1920 px ao abrir o Painel do Mestre.

## 6. Ocultação no servidor e na visão do jogador

A V2 entregava dados da cena ao cliente e aplicava a máscara depois. Na V2.1, RLS, RPCs da cena, autorização do Storage e autorização usada pela Edge de variantes verificam cena, papel e posição. O jogador recebe somente a projeção autorizada. O Tabletop não abre a listagem geral da cena para jogadores e mantém o controle da ficha própria.

As tabelas brutas de tokens, eventos de tokens e objetos legados saem da publicação Realtime. A projeção do Tabletop recebe um sinal por papel com revisão e identificador opaco. Inserções, movimentações e exclusões que permanecem sob a máscara não avançam o sinal do jogador. Mudanças de visibilidade atualizam os dados autorizados e removem a possibilidade de seleção ao ocultar. A projeção de combate verifica a mesma máscara quando o participante está ligado ao mapa. Ocorrências adicionais de uma criatura que o mestre revelou deliberadamente no combate continuam independentes da ocorrência no mapa. A identidade de replicação dos cartões de combate usa um UUID separado do ID do participante para evitar que o campo de exclusão identifique a entidade. Imagens ou informações que já chegaram ao dispositivo durante uma revelação passada podem permanecer conhecidas.

## 7. Janela do mestre

A janela pode ser arrastada ou redimensionada pelo canto inferior direito. A alça também aceita setas do teclado. A geometria é limitada pela viewport, ajustada quando a resolução muda e salva ao terminar a interação. A ação **Restaurar tamanho e posição do Painel do Mestre** recupera o padrão. A grade se reorganiza em janela estreita. Essa interação é local.

## Homologação visual

Aplicação compilada pelo Vite e executada em Chromium local, com uma sessão de mestre e outra de jogador sobre dados artificiais. A homologação incluiu criar a máscara, revelar e ocultar, mover um token através da área, trocar de cena, abrir ficha em pop-up, conferir as três opções de classe e confirmar Combatente de NEX 0% para 5%. A janela também preservou a geometria ajustada após F5. As capturas mostram o resultado em cada resolução.

| Verificação | 1366 × 768 | 1920 × 1080 |
| --- | --- | --- |
| Barra do mestre e mapa | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-01-tabletop-fechado.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-01-tabletop-fechado.png) |
| Barra do jogador, controle próprio e ausência da lista geral | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-21-jogador-ferramentas.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-21-jogador-ferramentas.png) |
| Painel no tamanho padrão | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-02-painel-aberto.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-02-painel-aberto.png) |
| Painel reduzido | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-22-painel-menor.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-22-painel-menor.png) |
| Painel ampliado | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-23-painel-maior.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-23-painel-maior.png) |
| Lista textual e interruptores do personagem | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-07-tokens-textuais.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-07-tokens-textuais.png) |
| Aparências do NPC | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-25-tokens-npc.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-25-tokens-npc.png) |
| Aparências da criatura | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-26-tokens-criatura.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-26-tokens-criatura.png) |
| Aparência personalizada em uso | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-27-aparencia-personalizada.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-27-aparencia-personalizada.png) |
| Token Caído em cores | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-12-token-caido-colorido.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-12-token-caido-colorido.png) |
| Área escondida para o mestre | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-mestre-ocultacao.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-mestre-ocultacao.png) |
| Área escondida para o jogador | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-jogador-ocultacao.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-jogador-ocultacao.png) |
| Área revelada ao jogador | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-24-area-revelada.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-24-area-revelada.png) |
| Mesmo personagem na terceira cena | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-28-terceira-cena.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-28-terceira-cena.png) |
| Ficha em pop-up | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-ficha.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-ficha.png) |
| Evolução para NEX 5% | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-evolucao.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-evolucao.png) |
| Combate ativo e rodadas | [1366 × 768](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-09a-combate-ativo.png) | [1920 × 1080](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-09a-combate-ativo.png) |

## Impacto de recursos

| Recuperação de foco por resolução | V2, componente de `9023602` na mesma fixture | V2.1 |
| --- | ---: | ---: |
| Trocas de aba consecutivas | 20 | 20 |
| Amostras com o mapa ausente | 40 | 0 |
| Amostras com ausência ou alteração de imagem | 79 | 0 |
| Metadados do mapa | 20 | 20–21 |
| Acertos de cache em memória da imagem | 20 | 20–21 |
| URLs assinadas solicitadas para o mapa | 0 | 0 |
| Downloads do mapa, após aquecimento | 0 | 0 |
| Chamadas de API instrumentadas | 20 | 23–24 |
| Crescimento de canais | 0 | 0 |

As amostras vêm de eventos de visibilidade e de um observador de DOM e podem registrar mais de uma observação da mesma transição. Os JSON preservam a sequência temporal e mostram se o nó e o `src` continuam idênticos. O ensaio V2.1 também inclui perda e recuperação de conexão no Chromium, renovação de sessão e reingresso Realtime simulados pela fixture. Alt+Tab, minimização nativa, descarte completo da página pelo navegador e trânsito pelo serviço Realtime hospedado ficam pendentes. As medições de endpoints usam a instrumentação local da fixture. [1366 antes](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-foco-antes.json) · [1366 depois](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1366x768-foco.json) · [1920 antes](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-foco-antes.json) · [1920 depois](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/1920x1080-foco.json)

- O catálogo abriu com zero downloads, zero solicitações de URL assinada e zero imagens embutidas. A seleção consulta apenas a imagem aplicada e usa o cache existente.
- O redimensionamento gerou zero chamadas à API, zero chamadas de Storage e zero canais adicionais. Ajustes de recursos geraram zero redefinições integrais da projeção de tokens da cena.
- A seleção manual preservou o ID e as transformações. O assinante e a leitura inicial de notificações de recursos saíram da montagem global.
- O PostgreSQL local exercitou a cadeia de migrações e sessões autenticadas por papel, isolamento das três instâncias, RLS de mídia, projeção, visibilidade no combate e ausência de mudança no sinal do jogador para tokens escondidos. O Chromium exercitou a entrega incremental com a fixture. Cobrança, latência e tráfego WAL de produção ficam fora da medição local.

## Banco e migrações

O dry run da CLI 3.4.0 em `vksrkkaeeeadhvikohyl` retornou exatamente estas duas migrações, nesta ordem, sem seeds nem papéis pendentes.

1. [20261210130000_tabletop_visible_instances.sql](../supabase/migrations/20261210130000_tabletop_visible_instances.sql)
2. [20261210131000_tabletop_manual_appearances.sql](../supabase/migrations/20261210131000_tabletop_manual_appearances.sql)

O histórico remoto confirmou as migrações de Sobreviventes `20261210125000`, variantes `20261210126000` e Painel do Mestre V2 `20261210127000`.

## Edge Functions

Nenhuma Edge Function precisa ser publicada. A consulta ao projeto confirmou `character-token-image` v1, `character-progression` v21, `dice-roll` v23 e `game-action` v18 ativas. A autorização de imagem de variante é atualizada no SQL usado pela Edge existente.

## Regressão, build e Git

`node --test --test-concurrency=6 tests/*.test.mjs` terminou com **428 testes aprovados**, zero falhas e zero ignorados. `npm.cmd run build` passou com as duas flags de imagem ativas no processo local. `git diff --check` passou para os arquivos rastreados e `git diff --no-index --check` verificou os novos. O manifesto do commit coincide com os 29 arquivos locais e os quatro blocos PowerShell foram validados pelo parser. As mudanças permanecem na worktree, sem commit, push, migrações remotas ou deploy. [Log da regressão](C:/Users/Usuario/.codex/visualizations/2026/12/07/01a25031-5a21-7a32-b2d9-082edfa0937a/mesa-master-v21/regressao-final.log)

## Publicação manual em PowerShell

Execute os três blocos na mesma sessão. Eles reaproveitam variáveis e interrompem a sequência se o destino, o SHA, o plano ou o domínio divergirem. O candidato de produção é preparado antes da aplicação das migrações para reduzir a janela entre retirar a publicação Realtime antiga e disponibilizar o cliente novo. Durante a janela e após a promoção, abas que ainda carregam a V2 precisam ser atualizadas. As variáveis Production permanecem no projeto Vercel. O comando passa as duas flags verdadeiras apenas ao build do candidato.

### Bloco 1 · Conferência

```powershell
$mesaWorktree = 'C:\Users\Usuario\.codex\worktrees\mesa-sobreviventes-tokens\MESA'
$mesaBase = '9023602b7899b9f9cb0fd122f33de86c15debb8d'
$mesaRef = 'vksrkkaeeeadhvikohyl'
$mesaScope = 'marcrisfilhos-projects'
$mesaDomain = 'https://mesa-pi-lilac.vercel.app'
$mesaExpectedStable = 'dpl_ApBRPiAVUw5vp4pqMKeTsrKtv3XF'
$mesaExpected = @('20261210130000_tabletop_visible_instances.sql', '20261210131000_tabletop_manual_appearances.sql')
$mesaPaths = @(
    'src/components/PrivateImage.jsx'
    'src/components/PrivateServices.jsx'
    'src/components/ResourceNotifications.jsx'
    'src/components/character/CharacterTokenVariants.jsx'
    'src/components/character/useCharacterTokenCatalogue.js'
    'src/components/resource-notifications.css'
    'src/components/tabletop/MasterWindow.jsx'
    'src/components/tabletop/MyCharacterPanel.jsx'
    'src/components/tabletop/TabletopMasterPanel.jsx'
    'src/components/tabletop/TabletopWorld.jsx'
    'src/components/tabletop/master-window.css'
    'src/lib/character-token-variants.js'
    'src/lib/mesa-queries.js'
    'src/lib/private-image-cache.js'
    'src/lib/private-image-memory.js'
    'src/lib/resource-events.js'
    'src/lib/tabletop-token-motion.js'
    'src/pages/CampaignPage.jsx'
    'src/pages/TabletopPage.jsx'
    'src/pages/tabletop.css'
    'tests/live-player-links-db.test.mjs'
    'tests/migration25-chain.test.mjs'
    'tests/tabletop-browser.test.mjs'
    'tests/tabletop-ux.test.mjs'
    'tests/visual/homologacao-supabase.js'
    'tests/visual/homologacao-tabletop.jsx'
    'supabase/migrations/20261210130000_tabletop_visible_instances.sql'
    'supabase/migrations/20261210131000_tabletop_manual_appearances.sql'
    'docs/RELATORIO_PAINEL_MESTRE_V21.md'
)

function Get-MesaMain {
    $line = git ls-remote --exit-code origin refs/heads/main
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao ler a main no GitHub.' }
    ($line -split '\s+')[0]
}
function Get-MesaDeploy([string]$Deployment) {
    $response = npx.cmd --yes vercel@68.7.0 inspect $Deployment --scope $mesaScope --wait --json
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao inspecionar o deployment.' }
    $response -join "`n" | ConvertFrom-Json -ErrorAction Stop
}
function Confirm-MesaPlan {
    $response = npx.cmd --yes supabase@3.4.0 db push --dry-run --skip-vault "--remote=$mesaRef" --output-format json
    if ($LASTEXITCODE -ne 0) { throw 'Falha no dry run.' }
    $plan = $response -join "`n" | ConvertFrom-Json -ErrorAction Stop
    if (-not $plan.dryRun -or $plan.target.project_ref -ne $mesaRef -or
        ($plan.migrations -join '|') -ne ($mesaExpected -join '|') -or $plan.seeds.Count -or $plan.roles.Count) {
        throw 'O plano remoto divergiu das duas migrações esperadas.'
    }
    $plan.migrations
}

Set-Location -LiteralPath $mesaWorktree -ErrorAction Stop
git status --short
if ($LASTEXITCODE -ne 0) { throw 'Falha ao ler a worktree.' }
$mesaHead = git rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $mesaHead -ne $mesaBase -or (Get-MesaMain) -ne $mesaBase) { throw 'A base mudou.' }
$mesaStaged = @(git diff --cached --name-only)
if ($LASTEXITCODE -ne 0 -or $mesaStaged.Count) { throw 'Confira o que já está no índice.' }
$mesaChanged = @(git diff --name-only)
if ($LASTEXITCODE -ne 0) { throw 'Falha ao ler arquivos rastreados.' }
$mesaNew = @(git ls-files --others --exclude-standard)
if ($LASTEXITCODE -ne 0 -or (Compare-Object ($mesaPaths | Sort-Object) (($mesaChanged + $mesaNew) | Sort-Object))) {
    throw 'Os arquivos da worktree diferem do manifesto da V2.1.'
}
git -c core.safecrlf=false diff --check
if ($LASTEXITCODE -ne 0) { throw 'Corrija o whitespace do diff rastreado.' }
foreach ($path in $mesaNew) {
    $check = git -c core.safecrlf=false diff --no-index --check -- /dev/null $path 2>&1
    if ($LASTEXITCODE -gt 1 -or $check) { $check; throw "Whitespace em $path." }
}
node --test --test-concurrency=6 tests/*.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'A regressão falhou.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'O build falhou.' }
$mesaStable = Get-MesaDeploy $mesaDomain
if ($mesaStable.id -ne $mesaExpectedStable -or $mesaStable.readyState -ne 'READY') { throw 'O destino atual do domínio mudou.' }
Confirm-MesaPlan
```

### Bloco 2 · Commit e candidato Vercel

A configuração versionada `git.deploymentEnabled: false` desabilita deploys da integração Git. Automações externas ao repositório e à Vercel precisam ser conferidas no ambiente do projeto. Valide também se o workflow usado mantém o domínio no deploy estável durante a preparação.

```powershell
git add -- @mesaPaths
if ($LASTEXITCODE -ne 0) { throw 'Falha ao preparar a V2.1 no Git.' }
git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'Revise o whitespace no índice.' }
$mesaStaged = @(git diff --cached --name-only)
if ($LASTEXITCODE -ne 0 -or (Compare-Object ($mesaPaths | Sort-Object) ($mesaStaged | Sort-Object))) { throw 'O índice difere do manifesto.' }
git diff --cached --stat
if ($LASTEXITCODE -ne 0) { throw 'Falha ao conferir o resumo do commit.' }
git commit -m 'Aprimora o Painel do Mestre V2.1 e protege tokens ocultos'
if ($LASTEXITCODE -ne 0) { throw 'Falha no commit local.' }
$mesaRelease = git rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Falha ao obter o SHA da V2.1.' }
$mesaRemaining = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $mesaRemaining.Count) { throw 'A worktree precisa estar limpa para gerar o candidato.' }
$mesaConfig = Get-Content -LiteralPath vercel.json -Raw | ConvertFrom-Json -ErrorAction Stop
if ($mesaConfig.git.deploymentEnabled -ne $false) { throw 'Confira o acionamento automático do Git na Vercel.' }
npx.cmd --yes vercel@68.7.0 link --project mesa --scope $mesaScope --yes
if ($LASTEXITCODE -ne 0) { throw 'Falha ao vincular o projeto na Vercel.' }
$mesaOutput = npx.cmd --yes vercel@68.7.0 deploy --prod --skip-domain --scope $mesaScope --yes `
    --build-env VITE_PERSIST_PRIVATE_IMAGES=true --build-env VITE_PERSIST_PRIVATE_IMAGES_C2=true
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar o candidato da V2.1.' }
$mesaCandidateUrl = $mesaOutput | Where-Object { $_ -match '^https://[a-z0-9.-]+\.vercel\.app/?$' } | Select-Object -Last 1
if (-not $mesaCandidateUrl) { throw 'Identifique a URL imutável do candidato.' }
$mesaCandidate = Get-MesaDeploy $mesaCandidateUrl
if (-not $mesaCandidate.id -or $mesaCandidate.id -eq $mesaStable.id -or $mesaCandidate.readyState -ne 'READY' -or
    (Get-MesaDeploy $mesaDomain).id -ne $mesaStable.id) { throw 'Confira o candidato e o domínio antes de migrar.' }
$mesaCandidate | Select-Object id, url, readyState, target
```

### Bloco 3 · Migrações, domínio e GitHub

Quando for solicitado pelo Supabase, confirme a aplicação somente das duas migrações listadas. Nenhuma Edge Function precisa de publicação. Faça a homologação autenticada no domínio oficial quando a origem imutável estiver sujeita a restrições de CORS. Nesse caso a primeira verificação hospedada completa ocorre com a mudança acessível aos jogadores, por isso o procedimento registra o deploy estável e adia o Git push até a confirmação.

```powershell
if ((Get-MesaMain) -ne $mesaBase -or (Get-MesaDeploy $mesaDomain).id -ne $mesaStable.id) { throw 'A main ou o domínio mudou.' }
Confirm-MesaPlan
npx.cmd --yes supabase@3.4.0 db push --skip-vault "--remote=$mesaRef"
if ($LASTEXITCODE -ne 0) { throw 'Falha ao aplicar as migrações. Confira o histórico antes de prosseguir.' }
$mesaHistory = npx.cmd --yes supabase@3.4.0 migration list "--remote=$mesaRef" --output-format json
if ($LASTEXITCODE -ne 0) { throw 'Falha ao conferir o histórico do backend.' }
$mesaVersions = ($mesaHistory -join "`n" | ConvertFrom-Json -ErrorAction Stop).migrations
foreach ($version in @('20261210130000', '20261210131000')) {
    if (-not ($mesaVersions | Where-Object { $_.local -eq $version -and $_.remote -eq $version })) {
        throw "A migração $version não consta no histórico remoto."
    }
}
npx.cmd --yes vercel@68.7.0 promote $mesaCandidate.id --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha na promoção. Confira o destino do domínio.' }
if ((Get-MesaDeploy $mesaDomain).id -ne $mesaCandidate.id) { throw 'O domínio ainda não aponta para a V2.1.' }
$mesaValidation = Read-Host 'Depois do checklist hospedado abaixo, digite APROVADO para publicar a main'
if ($mesaValidation -cne 'APROVADO') { throw 'O GitHub permanece na versão anterior. Use o rollback se necessário.' }
$mesaHead = git rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $mesaHead -ne $mesaRelease -or (Get-MesaMain) -ne $mesaBase -or
    (Get-MesaDeploy $mesaDomain).id -ne $mesaCandidate.id) { throw 'O SHA ou o domínio mudou.' }
git push origin HEAD:main
if ($LASTEXITCODE -ne 0) { throw 'Falha ao sincronizar a main. Preserve o histórico remoto.' }
if ((Get-MesaMain) -ne $mesaRelease -or (Get-MesaDeploy $mesaDomain).id -ne $mesaCandidate.id) {
    throw 'O SHA remoto ou o destino efetivo do domínio não é o esperado.'
}
Get-MesaDeploy $mesaDomain | Select-Object id, url, readyState, target
```

### Checklist hospedado no domínio oficial

- Em duas sessões autorizadas, confira ausência de entidades escondidas nas respostas e eventos normais do jogador, revele uma área, mova um token novamente para a área e troque de cena. Verifique o Storage e o canal Realtime do jogador.
- Confirme as aparências secretas e Caído no mapa quando revelado, a sincronização de PV entre sessões e o retorno ao modo automático. Confira NPC, criatura, ficha de jogador, dados, ataque, ritual, inventário e evolução.
- Confira a mesma ficha em três cenas, o tamanho da janela após F5 e o mapa com as flags de cache ativas. Repita Alt+Tab e minimização num desktop e confira a aba Rede.
- Confira o ID do deployment resolvido pelo domínio. A conclusão do build, o estado Ready do candidato e o SHA da `main` servem como verificações distintas.

### Rollback do frontend

As migrações permanecem aplicadas para preservar as instâncias, escolhas e restrições de visibilidade. O frontend anterior pode consultar os snapshots autorizados. Seu fluxo legado de Realtime para tokens fica sem as atualizações automáticas; durante o rollback, atualize a cena manualmente enquanto um frontend compatível é promovido. Nenhuma publicação bruta deve ser reativada. Caso o Git push já tenha ocorrido, o rollback do domínio não muda o histórico do GitHub.

```powershell
if (-not $mesaStable.id) { throw 'Recupere o ID estável registrado no bloco 1.' }
npx.cmd --yes vercel@68.7.0 rollback $mesaStable.id --scope $mesaScope
if ($LASTEXITCODE -ne 0) { throw 'Falha no rollback da Vercel.' }
if ((Get-MesaDeploy $mesaDomain).id -ne $mesaStable.id) { throw 'O domínio ainda não aponta para o deploy anterior.' }
Get-MesaDeploy $mesaDomain | Select-Object id, url, readyState, target
```

## Arquivos da entrega

O manifesto do bloco 1 enumera os 29 arquivos a preparar, incluindo as três remoções do assinante global, as duas novas migrações e este relatório. As 52 capturas e os quatro registros de foco ficam no diretório de evidências deste chat.

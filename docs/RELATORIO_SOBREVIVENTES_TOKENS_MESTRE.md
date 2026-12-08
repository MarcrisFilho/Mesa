# Evolução de Sobreviventes, tokens e Painel do Mestre

**Worktree** `C:\Users\Usuario\.codex\worktrees\mesa-sobreviventes-tokens\MESA`

## Auditoria inicial

| Verificação | Resultado |
| --- | --- |
| Checkout inicial | `codex/mesa-fase-d-preview`, `593223fe347f55cbfb4d6218fe2b568486bfe727`, árvore limpa, 1 commit à frente e 3 atrás do seu upstream. |
| GitHub | `main` e HEAD remoto em `87c3133092a30446c2cb594b93fa864a278e3bab`. O branch remoto de Preview permanecia em `15b3044`. O checkout inicial estava sem a implementação mais recente de autosave, Caído automático e ocultação por cena. |
| Checkout de entrega | Worktree `codex/mesa-sobreviventes-tokens`, baseada em `origin/main` no commit `87c3133`. O outro checkout e o commit local foram preservados. |
| Vercel | Domínio oficial aponta para `dpl_3oVFCwGVrWjX5B81KjLkxvMES47N`, Ready, produção, de 04/12/2026 às 21h26 no horário de Brasília. O chunk `TabletopPage-DylEVbF1.js` publicado contém o botão, a consulta e a RPC de ocultação. O `inspect` retornou o ID da publicação sem o SHA de origem. |
| Supabase oficial | Histórico de 42 migrações até `20261210124000`. Consulta de catálogo confirmou `tabletop_scene_fog`, `save_tabletop_fog_area` e a publicação em `supabase_realtime`. A contagem retornou zero configurações persistidas no momento da auditoria. |
| Edge Functions oficiais | `private-auth` v12, `dice-roll` v23, `game-action` v18, `tabletop-combat` v14, `character-progression` v20 e `campaign-deletion` v12 estavam ativas. |
| Flags | O pacote publicado contém a ocultação, que independe de flag. A publicação anterior documenta uso das flags de persistência C e C2. A configuração corrente dessas variáveis na Vercel ficou pendente de conferência administrativa. Esta alteração não introduz flag de mídia nem modifica as variáveis remotas. |

### Locais escondidos no Tabletop

A divergência de Git explica a ausência do recurso no checkout inicial. Em produção, frontend e banco já ofereciam os componentes de ocultação, então a causa de uma tentativa específica de criação sem efeito no site oficial segue indeterminada. O código continha um defeito reproduzível de camada. Mesmo com uma área salva e mascarada, os tokens eram desenhados acima da cobertura. A correção impede a renderização e interação com tokens cujo centro está numa área coberta para jogadores e mantém a visão e a edição integrais para o mestre. Respostas Realtime incompletas disparam uma leitura direcionada da máscara. A leitura inicial, a revisão concorrente, a troca de cena e a política de permissão continuam usando a tabela e a RPC existentes.

Foram exercitadas em PostgreSQL local a criação, edição, revelação, nova ocultação, remoção, conflito de revisão, troca do papel, acesso à cena ativa, persistência da geometria e exclusão em cascata. A fixture React verifica que o token desaparece e reaparece sem pedir o mapa novamente. A máscara controla a apresentação. O jogador autorizado à cena continua recebendo a imagem original do mapa e as projeções da cena conforme as políticas existentes. A homologação autenticada do site oficial ficou pendente.

### Evolução de Sobreviventes

O criador passa a persistir NEX 0%. Sobreviventes antigos armazenados com NEX 5% são tratados como NEX 0% apenas para exibição e elegibilidade ao Treinamento Especial. A conversão mantém o mesmo ID, proprietário, atributos, origem, módulos existentes, inventário, fotos e vínculos. O histórico registra a nova classe, as escolhas, os ganhos e os rituais. A primeira trilha da nova classe segue o fluxo de NEX 10%.

| Classe | Ganho de PV / PE / SAN | Escolhas e benefícios |
| --- | --- | --- |
| Combatente | +8 / +0 / +0 | Luta ou Pontaria, Fortitude ou Reflexos, armas táticas, proteções leves e Ataque Especial. |
| Especialista | +4 / +1 / +4 | Seis perícias livres, proteções leves, Eclético e Perito com duas perícias treinadas elegíveis. |
| Ocultista | +0 / +2 / +8 | Ocultismo, Vontade, duas perícias livres, Escolhido pelo Outro Lado e três rituais de 1º círculo. |

Os deltas são aplicados aos máximos existentes e aos atuais configurados, preservando o déficit e a preferência explícita de limite. Regras de crescimento da classe passam a valer nos NEX seguintes. Treinamentos e proficiências existentes são mantidos e o catálogo fornece as referências de habilidades. Seguindo a regra de duplicação usada pelo criador, uma perícia obrigatória já treinada vira escolha livre. A ficha guarda a especialização e o histórico anteriores. O MESA não registra os estágios intermediários do suplemento em campos estruturados. Exceções de estágio 4, como a troca de Pancada Forte ou Entendido e seus descontos de PE, continuam exigindo resolução manual quando adquiridas na mesa. Rituais preexistentes do Sobrevivente permanecem na ficha e a concessão inicial do Ocultista recebe três rituais distintos adicionais. [Treinamento Especial, Sobrevivendo ao Horror, p. 32](https://studylib.net/doc/28215017/-sobrevivendo-ao-horror-v1)

A Edge `character-progression` usa a transação `confirm_nex_progression_v2`. Identidade, histórico e concessões persistem juntos. O servidor confere a autorização e a revisão, bloqueia mudanças de classe fora da transição e reconhece o reenvio do comando. O caminho de reconciliação de uma ficha legada continua autorizado pela regra existente.

### Tokens e Painel do Mestre

- O painel lista nome e jogador em uma RPC projetada. O seletor funciona para fichas fora do mapa e do combate e abre o pop-up existente sob demanda.
- O cadastro gerenciado por campanha suporta criar, nomear, substituir, excluir, selecionar e alterar disponibilidade. Um token do mestre começa secreto. Um token criado pelo jogador autorizado começa disponível. O jogador pode usar uma variante disponibilizada pelo mestre. O mestre controla a disponibilidade e as alterações cabíveis na campanha.
- Os interruptores incluem Base, Combate, Caído, galeria legada e variantes de campanha, sejam do jogador ou do mestre. Desligar uma imagem legada retira sua opção e seu uso naquela campanha. Ela permanece na biblioteca pessoal e nos demais vínculos autorizados. A ação de seleção do jogador no Tabletop valida a disponibilidade no servidor.
- A ordem de aparência usa a imagem disponível de Caído, a imagem disponível de Combate, a variante de campanha e as alternativas da ficha. A condição de queda e o checkbox Em combate continuam funcionando se a imagem correspondente estiver desligada. A alteração mantém posição, escala, rotação e espelhamento da instância. O pop-up mantém os controles existentes da ficha.
- O upload passa pelo editor e perfil `token` existentes. O objeto otimizado, com transparência e proporção preservadas conforme o perfil, só vira uma variante após confirmação. Objetos substituídos, removidos ou abandonados permanecem rastreados para limpeza. A fila é drenada nas operações seguintes e pode manter entradas se o envio for interrompido e ninguém voltar a operar naquela conta.

### Banco, RLS e Edge

1. `20261210125000_survivor_special_training.sql` ajusta as validações de NEX e perícias na criação e amplia a transação de progressão, mantendo as funções e os eventos existentes.
2. `20261210126000_campaign_character_token_variants.sql` cria tabelas privadas de variantes, seleção, reservas e disponibilidade legada por vínculo, índices, bucket privado `mesa-token-variants`, avisos de catálogo e a chave opaca da aparência no token do mapa. As tabelas privadas são acessadas por RPC com autorização. A publicação Realtime tem apenas avisos por destinatário, sem IDs de variantes, nomes ou caminhos. O campo de mapa expõe uma chave distinta do cadastro e apenas para uma aparência aplicada à instância que o usuário pode ver.

O `Storage` aceita inserção com reserva autorizada. As políticas restritivas barram leitura, listagem, assinatura, alteração e exclusão direta do bucket para sessões do navegador. A nova Edge `character-token-image` valida a sessão via PostgREST no papel do usuário e, se autorizada, lê o objeto privado com credencial de backend. O navegador usa um Object URL em memória e recebe resposta `private, no-store`. A reabertura com a mesma versão revalida a autorização e pode reutilizar os bytes. Ocultar uma variante disponível que estava selecionada remove a seleção e a chave de mapa. A entrega de bytes de uma variante secreta no mapa só é autorizada enquanto uma instância visível aponta para essa aparência e seu centro está fora das regiões ocultas para o jogador. Uma imagem já vista por um usuário pode existir fora do cache da aplicação. [Controle de acesso do Storage](https://supabase.com/docs/guides/storage/security/access-control)

### Impacto de recursos

| Ação | Evidência local |
| --- | --- |
| Abrir aba do mestre | Uma RPC de elenco com projeção de três campos. Corpo de resposta de 70 B para um personagem sintético. Zero fichas completas consultadas por essa aba. |
| Selecionar personagem no painel | Uma RPC de catálogo. 169 B de resposta para uma variante sintética. Zero imagens, assinaturas, prefetch, Edge de mídia e leituras de ficha ou cena atribuídas ao painel. |
| Alternar disponibilidade | Uma RPC de escrita e uma reconsulta projetada. O Chromium confirmou zero imagens no painel e zero chamadas de Storage ao listar e operar galeria e variantes. A atualização SQL mantém a revisão do token de mapa quando a aparência efetiva não muda. |
| Seletor de tokens do jogador | Uma leitura projetada do próprio vínculo quando o Tabletop carrega o personagem. O seletor reaproveita o canal de avisos do catálogo e atualiza por vínculo. Imagens continuam sendo consultadas só pelas superfícies que as exibem. |
| Exibir variante no mapa ou em prévia | A frio, uma invocação da Edge, uma RPC de autorização e uma leitura de objeto. A quente, uma invocação e uma RPC mantêm a verificação do escopo e transferem zero bytes de imagem para versão inalterada. A renderização só monta o resolvedor para a aparência ou prévia em uso. |
| Sinais Realtime | Um canal de catálogo por conta e cliente, compartilhado por consumidores abertos. Alteração secreta só avisa o mestre. Revelação ou ocultação notifica os papéis autorizados. A cena usa a inscrição anterior de `tabletop_tokens`. O transporte e o fan-out real do Realtime hospedado não foram medidos. |
| Upload | Reserva, envio direto do arquivo otimizado, confirmação e drenagem da fila. Imagens legadas mantêm o pipeline e a política de cache anteriores. O mediador de mídia acrescenta processamento e tráfego interno para evitar URLs portadoras que continuariam válidas após revogação. |

O fluxo anterior tinha zero requisições atribuídas ao painel inexistente. O comparativo de regressão mede o comportamento de mídia do mapa e a troca mecânica com o mapa já aberto, preservando o único download inicial a frio e zero downloads adicionais nas alterações da fixture. Os valores de catálogo são corpos serializados da fixture, sem cabeçalhos, WebSocket ou Egress faturado. O Tabletop já possui hidratação do elenco para seus fluxos existentes. Abrir o novo painel usa exclusivamente as projeções descritas acima. [Teste de interface](../tests/tabletop-ux.test.mjs) · [Teste de mídia](../tests/token-variant-media.test.mjs)

### Validação e limites

- Cadeia de migrações aplicada a PostgreSQL local via PGlite. Testes com papéis de mestre, jogador e mestre de outra campanha cobrem persistência, autorização, privacidade do catálogo, reserva de arquivos, seleção, substituição, revogação, notificações separadas e o uso de um token secreto exclusivamente na cena. O teste valida também recuperação de queda, geometria, NEX 10%, rejeição de acesso sem permissão e idempotência de evolução.
- O gerador de contratos preserva o final de linha do arquivo no Windows e as migrações publicadas seguem sem alterações. O histórico remoto de `origin/main` permanece em `87c3133`, base desta worktree. O comparativo de Git não encontrou arquivos versionados removidos.
- A regressão final executou `node --test --test-concurrency=6 tests/*.test.mjs` com 425 testes aprovados, zero falhas e zero saltos. `npm run build` e `git diff --check` também passaram.
- As duas perspectivas foram executadas em Chromium em 1366 × 768 e 1920 × 1080 com a aplicação compilada, dois contextos de papel em abas e dados sintéticos. O teste usa os componentes e handlers reais da aplicação com um adaptador local de Auth, banco e avisos. Foram verificados desenho, revelação, nova ocultação, arrasto do token através da máscara, troca de cena, retorno à área persistida, interruptores, ficha de personagem ausente da cena e Treinamento Especial no pop-up. A largura útil do mapa ficou em 726 px e 1.280 px, respectivamente, ao abrir e operar o painel.
- A confirmação visual de NEX 5% exercitou Combatente. As escolhas de Especialista e Ocultista foram conferidas na interface, com a confirmação das três classes coberta pela suíte de regras. O portal da evolução abre dentro da ficha flutuante e mantém a interação com o diálogo ativo.
- A publicação ainda exige a conferência das sessões autenticadas, do Realtime e do gateway de Storage hospedados. [Roteiro Chromium](../tests/tabletop-browser.test.mjs) · [Cadeia SQL de testes](../tests/migration25-chain.test.mjs)

### Arquivos criados

- Evolução em `src/components/character/SurvivorEvolutionModal.jsx` e `src/domain/rules/survivor-transition.js`.
- Painel e mídia em `src/components/character/CharacterTokenTab.jsx`, `CharacterTokenVariants.jsx`, `useCharacterTokenCatalogue.js`, `ScopedCharacterTokenImage.jsx`, `character-token-variants.css`, `src/components/tabletop/TabletopMasterPanel.jsx` e `src/lib/character-token-variants.js`.
- Backend em `supabase/functions/character-token-image/index.ts`, `handler.js` e nas duas migrações listadas acima.
- Testes em `tests/survivor-transition.test.mjs`, `tests/token-variant-media.test.mjs`, `tests/tabletop-browser.test.mjs` e `tests/visual/homologacao-*`. Relatório em `docs/RELATORIO_SOBREVIVENTES_TOKENS_MESTRE.md`.

### Arquivos modificados

- Ficha em `src/components/character/CharacterCreator.jsx`, `CharacterSheet.jsx`, `DetailPanels.jsx`, `IdentityPanel.jsx`, `NexEvolutionModal.jsx`, `TokenPanel.jsx`, `character-sheet.css` e `src/components/UI.jsx`.
- Regras em `src/domain/character-creation.js`, `character-sheet.js`, `rules/character-calculations.js`, `rules/character-token.js` e `rules/nex-advancement.js`.
- Tabletop e cache em `src/components/tabletop/TabletopWorld.jsx`, `MyCharacterPanel.jsx`, `src/pages/TabletopPage.jsx`, `tabletop.css`, `src/lib/tabletop-fog.js`, `private-image-cache.js` e `private-image-memory.js`.
- Backend e configuração em `supabase/functions/character-progression/handler.js`, `supabase/config.toml`, `scripts/sync-contracts.mjs` e `vercel.json`. As migrações anteriores permanecem intactas.
- Fixtures em `tests/migration25-chain.test.mjs`, `survivor-db.test.mjs`, `tabletop-ux.test.mjs` e `visual/tabletop-preview.jsx`.

## Publicação manual

Os comandos abaixo são para a próxima janela de publicação executada pelo proprietário. Nenhum commit, push, aplicação de migração, Edge deploy ou deploy Vercel foi executado durante a entrega.

### 1. Verificações sem publicação

Na worktree anexada. O primeiro dry run remoto já retornou exatamente as duas versões abaixo, sem seeds nem roles. Repita antes de escrever em produção.

```powershell
Set-Location -LiteralPath 'C:\Users\Usuario\.codex\worktrees\mesa-sobreviventes-tokens\MESA'
git status -sb
git diff --stat
git diff --check
git diff
git ls-files --others --exclude-standard
git ls-remote origin refs/heads/main
npm test
npm run build
$env:MESA_SUPABASE_REF = 'vksrkkaeeeadhvikohyl'
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 functions list --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

O plano deve conter `20261210125000_survivor_special_training.sql` e `20261210126000_campaign_character_token_variants.sql`, nessa ordem. Se aparecer outro arquivo, confira o destino e o histórico antes de aplicar. Guarde o deploy imutável atual e a versão das duas Edge Functions. Confira a configuração de build do projeto `mesa` para `VITE_SUPABASE_URL`, a chave pública de frontend e as duas flags de persistência do build estável. Mantenha os valores efetivos existentes e as origens CORS autorizadas. Se for usar URL imutável nova para validar funções autenticadas, confira a origem exata e trate a autorização CORS temporária pelo procedimento de publicação anterior. [Runbook de produção anterior](arquivo/RELATORIO_FINAL_MESA_LOW_EGRESS.md)

### 2. Commit local para identificar o candidato

Revise a lista de arquivos antes de adicionar. A worktree foi criada para esta entrega, de modo que `git add --all` abrange os arquivos novos e modificados que aparecem na revisão. Se houver mudanças de outra tarefa, adicione os caminhos revisados individualmente.

```powershell
git add --all
git diff --cached --check
git diff --cached --stat
git commit -m "Adiciona Treinamento Especial, tokens privados e Painel do Mestre"
git rev-parse HEAD
```

### 3. Alterações em produção

Com o plano conferido e durante a janela do proprietário, aplique as migrações primeiro. A versão anterior do frontend pode continuar aberta durante a etapa aditiva. As duas Edges precisam do SQL novo. O primeiro deploy da Edge de imagem mantém `verify_jwt = true` e reutiliza as credenciais backend configuradas no projeto.

```powershell
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --skip-vault
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
npx --yes supabase@3.4.0 functions deploy character-progression --remote=$env:MESA_SUPABASE_REF --use-api
npx --yes supabase@3.4.0 functions deploy character-token-image --remote=$env:MESA_SUPABASE_REF --use-api
npx --yes supabase@3.4.0 functions list --remote=$env:MESA_SUPABASE_REF
```

Crie o candidato manual de produção com o domínio oficial ainda no estável. O `vercel.json` do candidato desliga deploys por Git. O deploy pela CLI permanece disponível. [Configuração Git da Vercel](https://vercel.com/docs/project-configuration/git-configuration) · [Deploy pela CLI](https://vercel.com/docs/cli/deploy)

```powershell
npx vercel link --project mesa --scope marcrisfilhos-projects
npx vercel deploy --prod --skip-domain --project mesa --scope marcrisfilhos-projects --build-env VITE_PERSIST_PRIVATE_IMAGES=true --build-env VITE_PERSIST_PRIVATE_IMAGES_C2=true
$mesaCandidate = Read-Host 'Cole a URL imutável do candidato Ready'
npx vercel inspect $mesaCandidate --scope marcrisfilhos-projects
```

Se a origem imutável ainda não estiver autorizada nas Edge Functions, obtenha autorização da janela e obtenha a lista atual completa no painel Supabase. Preserve o valor para restaurá-lo depois da homologação. [Publicação de Edge Functions pela API](https://supabase.com/docs/guides/functions/quickstart)

```powershell
$mesaCurrentOrigins = Read-Host 'Cole a lista atual completa de ALLOWED_ORIGINS, separada por vírgula'
if ([string]::IsNullOrWhiteSpace($mesaCurrentOrigins)) { throw 'Confira ALLOWED_ORIGINS no Supabase.' }
$mesaCandidateOrigin = ([uri]$mesaCandidate).GetLeftPart([System.UriPartial]::Authority)
$mesaUpdatedOrigins = (((($mesaCurrentOrigins -split ',') + $mesaCandidateOrigin) | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique) -join ',')
if ($mesaUpdatedOrigins -ne $mesaCurrentOrigins) {
    npx --yes supabase@3.4.0 secrets set "ALLOWED_ORIGINS=$mesaUpdatedOrigins" --remote=$env:MESA_SUPABASE_REF
}
```

Execute o checklist com duas contas autorizadas na campanha de homologação antes de promover. Quando o candidato estiver aprovado, publique o domínio e sincronize o GitHub somente por avanço rápido. Se `merge-base` retornar diferente de 0, interrompa o push e reconcilie a divergência.

```powershell
npx vercel promote $mesaCandidate --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
if ($mesaCurrentOrigins -and $mesaUpdatedOrigins -ne $mesaCurrentOrigins) {
    npx --yes supabase@3.4.0 secrets set "ALLOWED_ORIGINS=$mesaCurrentOrigins" --remote=$env:MESA_SUPABASE_REF
}
git fetch origin main
git merge-base --is-ancestor origin/main HEAD
if ($LASTEXITCODE -ne 0) { throw 'origin/main divergiu. Revise antes do push.' }
git push origin HEAD:main
git ls-remote origin refs/heads/main
```

### Checklist de homologação

- Compare o deploy oficial com o ID imutável aprovado e o Git remoto com o SHA do commit. Confira migrações, ambas as Edges e a origem CORS com as duas sessões.
- Escolha três fichas descartáveis, uma por classe. Cancele uma evolução, confirme novamente, repita uma ação e confira classe, PV, PE, SAN, habilidades, perícias, proficiências e rituais. Verifique o dano anterior, inventário, token e vínculo com um combate e avance uma ficha para NEX 10%.
- Cadastre um token do jogador e um secreto do mestre. Observe o Network do jogador com o painel aberto. O secreto deve estar ausente na ficha e nos avisos, sem nome ou caminho. Aplique sua aparência no mapa e confirme que só ela aparece, sem inclusão no catálogo do jogador. Revele, selecione, oculte e verifique a revogação de uma nova abertura. Teste troca de conta e reconexão.
- Substitua e exclua uma variante em uso. Verifique identidade, posição, tamanho, rotação, espelhamento e reaparecimento ao retornar à cena. Alterne Em combate, queda e recuperação. Cheque também uma falha de upload em homologação.
- Abra o Painel do Mestre com personagens dentro e fora da cena e do combate em 1366 × 768 e 1920 × 1080. A aba deve estar ausente para jogadores. Confirme abertura da ficha existente, espaço do mapa e navegação de combate. Observe zero downloads, assinaturas e prefetch de imagens ao abrir o painel, selecionar um personagem e alternar uma variante inativa.
- Desenhe, mova, redimensione, revele e oculte uma área em cena compartilhada. Observe as duas contas, tokens dentro e fora da cobertura, mapa integral para o mestre, troca de cena, reentrada e reconexão. Confira biblioteca, fichas, inventário, armas, ataques, rituais, rolagens, criaturas, NPCs, segredos, equipes, iniciativa, rodadas e ocultação de status com as contas de homologação.

### Rollback

Volte o domínio ao deploy imutável anterior registrado na etapa 1. O rollback do frontend deixa as configurações de áreas, evoluções já confirmadas, variantes e arquivos guardados. Desabilite o candidato na operação somente se necessário e mantenha o banco aditivo durante o diagnóstico. A versão anterior ignora a nova chave de imagem. Se o problema estiver na versão da Edge `character-progression`, o mantenedor pode republicar o código de `87c3133` numa worktree separada, preservando as migrações aplicadas e os eventos já confirmados. A Edge de mídia pode ser desativada em incidente por uma revisão operacional dirigida, preservando as políticas restritivas do bucket. Alterações de integridade ou reversões de evoluções confirmadas exigem compensação explícita baseada no evento e backup.

```powershell
$mesaStable = 'dpl_3oVFCwGVrWjX5B81KjLkxvMES47N'
npx vercel rollback $mesaStable --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
```

O rollback histórico `20261210123000_linked_token_down_state.sql` remove a coluna `automatic_down`, da qual o gatilho de variantes agora depende. Qualquer reversão SQL desse mecanismo deve começar com a retirada da dependência em migração compensatória revisada. Nunca apague o bucket nem remova versões do histórico para voltar apenas o frontend.

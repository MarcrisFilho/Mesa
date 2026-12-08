# MESA — Reconciliação do histórico de migrações

**04/12/2026 · Supabase CLI 3.4.0 · Projeto Mesa `vksrkkaeeeadhvikohyl`**

**Atualização operacional.** As **42 entradas** do histórico remoto foram conferidas na publicação LOW EGRESS. A retenção foi registrada por baseline com exceção aprovada. As duas migrações LOW EGRESS foram aplicadas e o dry run padrão posterior ficou vazio. `game-action` v11 e `dice-roll` v16 permanecem ativas. A Fase C foi ativada em 04/12/2026 com o mesmo código de aplicação do candidato `15b3044`. O deploy de `15b3044` com a persistência desligada permanece disponível para rollback. [Conclusão do backend](#conclusão-do-histórico-e-do-backend) · [Ativação da Fase C](RELATORIO_FINAL_MESA_LOW_EGRESS.md#34-ativação-definitiva-da-fase-c)

## Decisão inicial

**31 migrações antigas são elegíveis para reparação do histórico. Cinco permanecem inconclusivas e bloqueiam a publicação.** Nenhuma versão foi marcada como aplicada. O candidato `15b3044` e a tag `mesa-low-egress-fase5-candidato` coincidem. O branch remoto `main` permanece em `e7de81a` e o Preview permanece em `15b3044`. O ponto de retorno hospedado é o [deploy estável de `e7de81a`](https://vercel.com/marcrisfilhos-projects/mesa/CMjGnq4x1ML8SbTvfodDf7mmLVmU).

O histórico remoto ainda contém `001`, `002`, `003` e `20261105120000`. A pré-homologação de 03/12 registrou 38 arquivos no dry run. Na investigação de 04/12, li o histórico diretamente em transação somente leitura e preservei a captura. As duas migrações LOW EGRESS continuam pendentes. A única configuração remota alterada foi `ALLOWED_ORIGINS`, para acrescentar o Preview especificamente autorizado. [Pré-homologação e runbook](RELATORIO_FINAL_MESA_LOW_EGRESS.md)

## Evidência e critérios

- Reproduzi a cadeia local de `001` a `20261210120000` em PGlite e comparei o catálogo após cada arquivo com o estado final remoto. A comparação incluiu tabelas, colunas, tipos, defaults, constraints, índices, funções e assinaturas, triggers, views, RLS, privilégios efetivos dos papéis da aplicação, grants de coluna, Realtime e configuração do bucket `mesa-images`. A captura remota tem 2.543 entradas e inclui definições SQL, sem registros de personagens ou credenciais. A trajetória por arquivo mostra quando uma definição foi alterada ou removida mais tarde.
- O Supabase executa PostgreSQL 17.11. A fixture usa PostgreSQL 18.6. Os 380 registros de catálogo separados para `NOT NULL` na fixture foram conferidos pelo atributo `attnotnull` dos dois lados. Nas funções comparei corpo, argumentos, retorno, linguagem, volatilidade, segurança e `search_path`, com normalização apenas de finais de linha e espaço externo do corpo.
- Seis tabelas privadas têm RLS habilitada no remoto. `anon` e `authenticated` continuam sem privilégios nessas tabelas, `FORCE ROW LEVEL SECURITY` está desabilitado e o `service_role` preserva `BYPASSRLS`. Na cadeia afetada, são `reconcile_authorizations`, `expired_dice_commands`, `expired_tabletop_commands`, `tabletop_image_cleanup` e `encounter_start_reservations`. `login_buckets` pertence à migração `002` já registrada. A função extra `rls_auto_enable` ficou fora da atribuição às migrações antigas.
- O remoto conserva o nome `game_actions_check` para a constraint validada `num_nonnulls(character_id, campaign_character_id) <= 1`. A migração `20261112120000` reconhece expressamente essa variante e a mantém. A fixture entra pelo outro ramo e cria `game_actions_target_at_most_one` com a mesma definição. A comparação registrou essa equivalência sem exigir mudança de nome.
- Comparei seis catálogos de dados iniciais por contagem e hash do conteúdo, sem timestamps. Para dados operacionais, consultei somente agregados: estado das cenas, galerias legadas, projeção de status da equipe, retenção de eventos e cartões em encontros em andamento. A existência de uma definição ou a ausência atual de linhas elegíveis não é suficiente para concluir que um backfill histórico ocorreu.

**A** significa que o efeito sobrevivente completo foi comprovado ou substituído por alteração posterior compatível. **B** indica aplicação parcial, **C** ausência comprovada e **D** evidência insuficiente. Nenhum dos 36 arquivos foi classificado como B ou C. Os cinco D têm esquema reconhecido e evidência de dados incompleta.

## Classificação individual das 36 migrações antigas

| Arquivo | Classe | Evidência e divergência relevante |
| --- | :---: | --- |
| `20261106120000_dice_roll_history.sql` | A | `dice_rolls`, índices pessoal e de campanha, RLS e a assinatura original de `record_dice_roll` conferidos. As alterações posteriores das colunas/índices da tabela também aparecem na cadeia. |
| `20261107120000_game_resource_actions.sql` | A | `game_actions`, unicidade do comando, FKs, RLS e grants conferidos. A RPC foi substituída pela integridade de recursos de 10/11. A cardinalidade do alvo evoluiu para a variante compatível `<= 1` de 12/11. |
| `20261108120000_character_progression.sql` | A | `progression_events`, constraints, política de leitura, `confirm_nex_progression` e o guard de NEX na versão posterior de vínculos vivos conferidos. |
| `20261109120000_master_center.sql` | A | Sessões, encontros, pistas, revelações, eventos e permissão de segredo conferidos com policies, constraints e participação Realtime. Convites e leitura de assets correspondem às revisões posteriores. |
| `20261110120000_resource_integrity.sql` | A | Corpo e grants de `record_resource_action`, bump de revisão por instância, validações e triggers de integridade conferidos. |
| `20261111120000_tabletop.sql` | A | Cenas, tokens, eventos, acessos, passagens e marcadores conferidos. As remoções de policies/publicações e as funções sobrescritas coincidem com a simplificação e a versão posterior do Tabletop. |
| `20261112120000_campaign_deletion.sql` | A | Jobs, manifestos e fases de exclusão, preservação de fichas, guard de fontes e permissões conferidos. O CHECK remoto com nome legado satisfaz o próprio ramo compatível da migração. |
| `20261113120000_tabletop_scene_simplification.sql` | D | `sort_order`, cena ativa única, visibilidade, policies removidas e RPCs atuais conferidos. Seis cenas têm zero conflito de ordem e zero divergência de visibilidade. A ordenação original e a seleção da cena legada antes do backfill não são reconstruíveis com o estado atual. |
| `20261114120000_narrative_npcs.sql` | A | `narrative_npcs`, acesso, vínculo com token, movimento e triggers de validação/conservação conferidos. O guard de token corresponde à revisão posterior de mídia de NPC. |
| `20261115120000_official_origins.sql` | A | Tabela, policy e grants conferidos. As 26 origens têm o mesmo conteúdo da cadeia local. |
| `20261116120000_character_tokens.sql` | D | Coluna e FKs de imagem automática, escolha de variante, guard de mapa e remapeamento conferidos até seus sucessores. O preenchimento das imagens automáticas de tokens já existentes não tem trilha anterior suficiente. |
| `20261117120000_official_items.sql` | A | Catálogos, constraints e leitura conferidos. Os 106 itens e 10 suplementos coincidem integralmente por hash. |
| `20261118120000_official_abilities.sql` | A | Tabelas, grants e RLS conferidos. Os catálogos finais de 140 habilidades e 60 marcos coincidem, incluindo complementos e rótulos alterados em versões posteriores. |
| `20261119120000_official_rituals.sql` | A | 82 rituais com conteúdo idêntico, tabela de claims, triggers de cópia/guarda e RPC na versão de vínculos vivos conferidos. |
| `20261120120000_initial_training_and_occultist_powers.sql` | A | Novos poderes incluídos no catálogo de 140 habilidades com hash idêntico. Validação inicial e trigger correspondem ao sucessor de 04/12. |
| `20261121120000_fix_initial_training_origin.sql` | A | Efeito integral localizado em `validate_initial_training_insert`. A função sucessora de 04/12 conserva a validação e corresponde ao corpo remoto. O arquivo não faz backfill de fichas. |
| `20261122120000_interactive_nex_progression.sql` | A | `confirm_nex_progression_v2` e grants conferidos. Os dois rótulos de Engenhosidade coincidem como parte do hash dos 60 marcos. |
| `20261123120000_combat_roll_critical.sql` | A | Ligação e unicidade do crítico, validações e RPC substituída pelo contexto posterior de rolagem conferidas. |
| `20261124120000_dice_roll_critical_read_lock.sql` | A | A alteração em `record_dice_roll_v2` foi incorporada ao sucessor de 03/12, cujo corpo, assinatura e segurança conferem. |
| `20261125120000_campaign_entities.sql` | A | Validadores de criaturas, restrições da entidade, contrato de ficha e cópia NPC conferidos com as funções substituídas por vínculos vivos e mídia de NPC. |
| `20261126120000_live_player_links.sql` | A | Colunas e restrições de vínculo, autorização de ficha, convites, triggers e sincronização conferidos. `reconcile_authorizations` tem a proteção RLS adicional descrita acima. |
| `20261127120000_tabletop_team_and_player_tokens.sql` | A | Tabela de status, projeção de condições, acesso ao retrato e Realtime conferidos. Os quatro vínculos vivos têm exatamente a projeção esperada, incluindo recursos e condições. Zero derivados ausentes, divergentes ou extras. O trigger atual conserva essa materialização. |
| `20261128120000_tabletop_motion_and_downed_tokens.sql` | A | RPCs de aparência e escala, validações de transformação e caminho de imagem automática do token caído conferidos até o sucessor de mídia NPC. |
| `20261129120000_free_tabletop_tokens.sql` | A | Restrição legada removida, regra de token livre e guard atual conferidos. |
| `20261130120000_personal_sheet_realtime.sql` | A | `public.characters` está na publicação `supabase_realtime`, com as colunas e a ausência de filtro esperados. |
| `20261201120000_private_image_thumbnails.sql` | A | Coluna e constraints de miniatura em mídia privada conferidas. A configuração do bucket privado coincide. |
| `20261202120000_token_gallery_and_history_retention.sql` | D | Galeria, funções, triggers e publicação de rolagens conferidos. As dez fichas com variante legada têm galeria. Nenhuma cena tem mais de cinco eventos. As tabelas de tombstones existem com RLS adicional. O estado atual não comprova que os comandos já removidos foram todos registrados, nem quais fichas passaram pelo preenchimento original. |
| `20261203120000_dice_roll_context.sql` | A | `load_dice_context_v1`, `record_dice_roll_v2`, retenção e demais assinaturas/grants conferidos na versão anterior à Fase 4. |
| `20261204120000_survivor_initial_training.sql` | A | Funções e triggers de treino inicial e Sobrevivente, em fichas pessoais e de campanha, conferidos. Os blocos `DO` checam pré-requisitos ou instalam triggers. |
| `20261205120000_tabletop_scene_covers_and_transforms.sql` | A | Capa, transformações, grants de coluna, fila de limpeza, policies Storage e publicações de cenas/tokens conferidos. A fila privada tem a proteção RLS adicional. |
| `20261206120000_media_maintenance_rpc.sql` | A | `replace_media_asset_file_v1`, assinatura, controle esperado de conteúdo e grant administrativo conferidos. A definição não substitui arquivos durante a migração. |
| `20261207120000_encounter_combat_v2.sql` | A | Equipes, participantes, cartões, locks, reserva, RPCs, grants, índices e publicações conferidos. As projeções de status posteriores coincidem. A reserva privada tem RLS adicional. |
| `20261208120000_assigned_npc_media.sql` | D | 32 efeitos no catálogo conferidos, incluindo `restore_npc_media`, resolução de origem e imagem automática. Não há comparação anterior dos derivados. A regra usa timestamps, galeria personalizada e vínculos que podem ter mudado desde a execução. |
| `20261208121000_encounter_status_visibility.sql` | D | Projeções mestre/jogador, políticas, leitura e controle de status conferidos. Há zero NPCs ou criaturas em encontros em andamento na amostra. Isso não prova que o bloco de republicação atualizou os cartões em andamento no dia da migração. |
| `20261209120000_encounter_identity_visibility.sql` | A | Assinatura e corpo de `set_encounter_identity_visibility_v21`, permissões e comportamento SQL associado conferidos. |
| `20261210120000_equipment_customization.sql` | A | Contexto e guard de equipamento, funções/RPCs de recursos públicos, triggers e publicações relacionadas conferidos no catálogo final. |

## Plano para as cinco versões inconclusivas

| Versão | Evidência adicional ou intervenção futura |
| --- | --- |
| `20261113120000` | Buscar recibo datado de aplicação ou comparar criação/ordem/status de uma captura anterior com o resultado imediato. Se a ordem tiver sido editada desde então, preservar a ordem atual. Nunca reexecutar o ranking histórico para forçar equivalência. |
| `20261116120000` | Buscar recibo que identifique o arquivo integral ou conferir, com o proprietário, os tokens elegíveis na data e suas referências automáticas. Usar os contratos atuais para diferenciar imagem manual de imagem derivada. Qualquer divergência confirmada exige plano pontual aprovado. |
| `20261202120000` | Procurar recibo transacional ou arquivo anterior à retenção. Comparar comandos removidos com os tombstones e galerias pré/pós, sob acesso apropriado. Se a origem já não estiver disponível, registrar essa perda de evidência e projetar uma reconciliação versionada separada. Evitar nova limpeza em massa. |
| `20261208120000` | Procurar recibo da execução que cubra os dois `UPDATE`s. Se houver uma captura anterior, comparar só NPCs vinculados e seus tokens, preservando galerias personalizadas e as referências atuais. Confirmar escopo com o proprietário antes de qualquer ajuste. |
| `20261208121000` | Buscar recibo da transação ou uma captura de encontros ativos na data. Demonstrar que não havia casos elegíveis então ou que as projeções foram materializadas. Um encontro de teste novo valida o contrato atual, com a evidência histórica ainda separada. |

Sem uma dessas provas, as cinco versões permanecem fora da lista de reparação. A compatibilidade do esquema em si não elimina essa lacuna. O dry run de uma futura autorização só pode listar exclusivamente as duas LOW EGRESS após resolver essas cinco versões com evidência adequada ou uma reconciliação versionada aprovada.

## Capturas, comandos e rollback

As evidências privadas estão em `%LOCALAPPDATA%\MESA\maintenance\migration-reconciliation-2026-12-04`. `remote-history.json` guarda as quatro linhas do histórico, com o conteúdo disponível de cada registro. `remote-catalog.json` guarda o esquema relevante, incluindo funções e políticas. `delta-per-migration.json` liga as entradas de catálogo aos arquivos e seus sucessores. `remote-data-checks-with-conditions.json` guarda somente contagens e hashes. Os dois snapshots principais têm SHA-256:

- `remote-history.json` — `B38A4C2E17CBCA0988E4661F77E2A11AFFDE66FDF0CA343A71DDBAA100B6DBC3`
- `remote-catalog.json` — `EF319F0599437C6D4E719D83D0AED4C6CD6ED87C37C6472E8BFAE348DB82ACD2`

O histórico e o catálogo completos foram capturados antes de qualquer reparação de migrações e após a alteração independente de CORS. Para a alteração de CORS, a lista de origens de retorno foi validada pelo digest remoto antes da escrita. O histórico lido em 04/12 coincide com a listagem de 03/12. Também confirmei no catálogo a ausência do atalho de edição de título e da nova RPC da Fase 4.

Na CLI 3.4.0, `migration repair <versão> --status applied --remote=<ref>` insere a entrada de histórico sem executar o SQL do arquivo. `--status reverted` remove a entrada, com o esquema e os dados preservados. Execute somente depois da aprovação explícita, com a referência abaixo conferida e uma nova captura somente leitura imediatamente antes. Use um comando por versão e registre quais retornaram sucesso. Pare no primeiro alvo, saída ou registro inesperado. [Guia oficial de migrações](https://supabase.com/docs/guides/deployment/database-migrations) · [Referência da CLI](https://supabase.com/docs/reference/cli/supabase-migration-list)

```powershell
$env:MESA_SUPABASE_REF = 'vksrkkaeeeadhvikohyl'
$mesaEvidence = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/migration-reconciliation-2026-12-04'
npx --yes supabase@3.4.0 db query --remote=$env:MESA_SUPABASE_REF --read-only --file (Join-Path $mesaEvidence 'history.sql') > (Join-Path $mesaEvidence 'history-before-approved-repair.json')
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
```

Lista exata elegível mediante aprovação. O loop solicita e aguarda a confirmação da CLI para cada versão. Execute em checkout do candidato com `supabase/migrations` presente.

```powershell
$mesaEligible = @(
  '20261106120000', '20261107120000', '20261108120000', '20261109120000'
  '20261110120000', '20261111120000', '20261112120000', '20261114120000'
  '20261115120000', '20261117120000', '20261118120000', '20261119120000'
  '20261120120000', '20261121120000', '20261122120000', '20261123120000'
  '20261124120000', '20261125120000', '20261126120000', '20261127120000'
  '20261128120000', '20261129120000', '20261130120000', '20261201120000'
  '20261203120000', '20261204120000', '20261205120000', '20261206120000'
  '20261207120000', '20261209120000', '20261210120000'
)
$mesaRepairLog = Join-Path $mesaEvidence ('approved-repair-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt')
foreach ($mesaVersion in $mesaEligible) {
  npx --yes supabase@3.4.0 migration repair $mesaVersion --status applied --remote=$env:MESA_SUPABASE_REF
  if ($LASTEXITCODE -ne 0) { throw "Interrompido em $mesaVersion. Confira o histórico antes de continuar." }
  Add-Content -LiteralPath $mesaRepairLog -Value $mesaVersion
}
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
```

Para reverter uma reparação histórica, compare a captura anterior com o histórico corrente. Defina `$mesaVersion` como uma versão que entrou no lote autorizado e que ainda não recebeu SQL numa execução real. Remova somente essas entradas novas, de trás para frente, e confira a captura final. A lista original de quatro versões e os dois arquivos LOW EGRESS ficam fora do rollback histórico.

```powershell
npx --yes supabase@3.4.0 migration repair $mesaVersion --status reverted --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
```

Depois de solucionar as cinco versões inconclusivas, um novo dry run em janela autorizada deve mostrar, nessa ordem, apenas `20261210121000_encounter_title_only_update.sql` e `20261210122000_low_egress_edge_context.sql`. Qualquer versão inesperada interrompe a publicação. Em autorização de release separada, siga SQL da Fase 1, SQL da Fase 4, validação do frontend estável com a Edge antiga, publicação somente de `game-action`, homologação e promoção do frontend com a persistência desligada. [Procedimento de publicação e compensações](RELATORIO_FINAL_MESA_LOW_EGRESS.md#25-publicação-futura-e-homologação-manual)

## Preview e homologação possível

O [deploy Ready de `15b3044`](https://vercel.com/marcrisfilhos-projects/mesa/3GBnaL3gRDabiRvTjKXdNpqaq22K) está no [alias autorizado](https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app/). O digest original foi preservado e a lista recebeu somente a origem exata `https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app`. O `private-auth` retornou **204** para produção e para o Preview com o cabeçalho exato. Uma origem não cadastrada recebeu **403**. Um GET pelo Preview chegou à validação de método e recebeu **405** com CORS correto. Isso confirma a liberação para alcançar a autenticação. O provisionamento e o login real com credenciais ficam com o proprietário. A proteção Vercel ainda exige sessão para verificar a flag no artefato hospedado. A configuração do branch foi mantida com persistência prevista desligada.

O percurso do backend atual começa por confirmar flag `false` ou ausente e fazer um login de mestre e um de jogador. Em seguida, testar Dashboard, Biblioteca, ficha e autosave, inventário, equipamentos e regras de visibilidade. Em um único mapa, conferir ficha flutuante, troca de cena, token, Realtime e reuso binário em memória. Repita os caminhos essenciais no celular. Cancele se o teto de 40 MB se aproximar. A edição otimizada de título, o contexto novo de recursos e as melhorias SQL de rolagem exigem o backend atualizado para o aceite final. Ao terminar a homologação, a retirada da origem deve preservar a lista corrente e remover somente esse alias.

Em janela autorizada para remover a origem, confira se o digest ainda corresponde à lista temporária registrada. Se houve mudança intermediária, prepare um arquivo privado a partir da lista corrente com a remoção exclusiva do alias. Caso o digest permaneça igual, o arquivo de retorno conferido para essa alteração pode ser aplicado.

```powershell
$mesaOriginRollback = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/phase-d/allowed-origins-rollback.env'
npx --yes supabase@3.4.0 secrets set --remote=$env:MESA_SUPABASE_REF --env-file $mesaOriginRollback
```

Depois da retirada, verifique novamente 204 com CORS para produção e 403 para a origem removida.

## Orçamento e risco para domingo

A base preventiva é aproximadamente **420 MB sem cache** para o ciclo de 06/11 a 06/12, conforme a captura anterior de todos os projetos. Quinta e sábado foram cancelados. Reservas do mesmo ciclo: 10 MB para a reconciliação, 40 MB para homologação, 100 MB para domingo, 150 MB operacionais e 120 MB adicionais. A eventual renovação da franquia antes da sessão exige confirmação no painel. O valor desta etapa é uma base preventiva, pois não houve nova captura do painel.

As respostas SQL preservadas em JSON somam **829.652 B de saída da CLI**, incluindo o catálogo, histórico e agregados. Esse tamanho mede os arquivos locais serializados e não equivale à transferência HTTP comprimida ou ao Egress de cobrança. As sondagens da Edge transferiram **282 B em corpos observados**. Houve zero download de mídia e não foi atribuído um delta em Egress faturado a partir desses números.

O risco central é alterar o histórico sem evidência sobre backfills e, em seguida, mascarar a perda de dados históricos. O outro risco é tratar o sucesso de login e navegação no Preview como comprovação do backend novo. Se as cinco versões e a homologação completa não forem resolvidas antes de 06/12, mantenha o deploy estável `e7de81a` com a persistência desligada para a sessão.

Os **13 testes locais dirigidos** passaram, cobrindo autenticação, RLS, cadeia de migrações, transição e compensação. `git diff --check` passou. A lista de 31 comandos foi conferida contra as 36 linhas de classificação e os arquivos reais.

**Impacto de recursos.** Apenas verificação dirigida, consultas de leitura e liberação exata de CORS para o Preview. A reconciliação não executou reparação, `db push`, republicação de Edge ou promoção de frontend.

## Resultado pós-reparação das 31 versões

Em 04/12, a autorização explícita cobriu as 31 linhas A da classificação inicial. Confirmei o projeto **Mesa** `vksrkkaeeeadhvikohyl`, o candidato/tag `15b3044`, `main` em `e7de81a` e os arquivos históricos iguais ao checkout aprovado. Preservei uma nova captura antes da primeira escrita, com as mesmas quatro entradas iniciais. Executei `migration repair --status applied` uma vez por versão, com lista fechada e recibos. A leitura posterior confirmou **35 entradas**, as quatro originais íntegras e exatamente as 31 novas. A CLI registrou somente o histórico. Nenhum SQL antigo foi reaplicado.

O dry run padrão retornou `DbPushMissingRemoteError` porque as cinco lacunas antigas precedem a última versão agora registrada. Esse comportamento era esperado para o novo ordenamento do histórico. Para enumerar o plano, executei também o modo diagnóstico com `--include-all` e `--dry-run` juntos. Ele confirmou **exatamente sete arquivos**, sem seeds nem roles:

1. `20261113120000_tabletop_scene_simplification.sql`
2. `20261116120000_character_tokens.sql`
3. `20261202120000_token_gallery_and_history_retention.sql`
4. `20261208120000_assigned_npc_media.sql`
5. `20261208121000_encounter_status_visibility.sql`
6. `20261210121000_encounter_title_only_update.sql`
7. `20261210122000_low_egress_edge_context.sql`

O comando abaixo é somente diagnóstico. Em publicação real, o plano precisa passar no dry run padrão apenas com as duas LOW EGRESS. A opção `--include-all` do diagnóstico fica fora do comando de aplicação.

```powershell
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --include-all --skip-vault
```

Capturas e recibos privados estão no subdiretório `five-pending-20261204-081658` da pasta anterior. `history-before.json` tem SHA-256 `B0FE03230AC018F595C919FAD590A57143583CE1548A831AA110C1C923A374C6`. `history-after.json` tem SHA-256 `1CBE89493C6DBC5E4885EEA22B25AB350035EF447DA385DBF197C27A172C9C81`. `recorded-versions.txt`, os 31 recibos e `dry-run-include-all.json` documentam o lote. `dry-run-after.json` guarda a resposta de bloqueio do modo padrão. [Referência Supabase CLI](https://supabase.com/docs/reference/cli/supabase-migration-list)

## Estado atual das cinco pendências

As classes abaixo seguem o escopo desta segunda etapa. **A** indica efeito necessário atualmente satisfeito. **B** indica efeito absorvido pelo contrato posterior. **C** indica divergência atual que pede decisão ou correção. **D** indica relevância atual incerta. Essas conclusões podem fundamentar uma reconciliação **por estado atual**. Elas preservam a distinção entre compatibilidade atual e comprovação de uma execução histórica.

| Versão | Classe no estado atual | Universo e inconsistências observadas | Disposição |
| --- | :---: | --- | --- |
| `20261113120000` | A | 6 cenas, 1 campanha com cenas e 1 cena ativa. Zero empate de ordem, revisões inválidas, multiplicidade de cenas ativas ou desvios de visibilidade. Todos os 6 mapas e as 6 capas passam nas referências de campanha e escopo. | Equivalência atual. Ordem definida pelo mestre preservada. |
| `20261116120000` | B | 22 tokens. Os 4 vinculados têm a imagem automática prevista e as 18 imagens manuais têm escopo válido. Zero vínculo quebrado, imagem automática ausente quando exigida ou divergência do resolvedor atual. Nenhum token da amostra estava oculto ou caído. | O resolvedor de vínculos, estados e galeria posterior satisfaz o efeito atual. Os testes locais cobrem Base, Combate, Caído, escolhas manuais e ocultação. |
| `20261202120000` | C | 21 eventos de cena com zero excesso de retenção ou comando duplicado. Das 172 rolagens, 92 estão depois da quinta posição no respectivo escopo. Uma é protegida por regra de referência ou dependência. As outras 91 são ataques combinados retidos por um `NULL` na condição de expiração. Todos os 91 já têm tombstone com hash correspondente. Zero duplicidade ou divergência de hash. Há também 5 referências legadas concentradas numa ficha sem vínculo vivo, tratadas separadamente abaixo. | Idempotência preservada. A retenção física dos 91 casos é a divergência comprovada. Proposta prospectiva e compensação preparadas. |
| `20261208120000` | A | 6 NPCs atribuídos, todos com retrato válido e galeria não vazia. Zero origem atribuída inválida, retrato ausente ou referência de galeria quebrada nesse grupo. Nenhum desses seis está colocado na mesa. | Equivalência no estado atual. As fixtures cobrem um NPC atribuído colocado, mídia herdada, personalização e autorização por papel. |
| `20261208121000` | B | 2 encontros armazenados, nenhum em `waiting` ou `active`. Zero card de jogador com campos além da projeção permitida. RLS está ativa nas duas tabelas de cards e as publicações de estado e cards estão presentes. As contagens de defeito em equipes, participantes, revisões e projeções ativas são zero por ausência de casos ativos. | Contrato atual confirmado em fixture com combate em andamento, visibilidade de identidade, status e Realtime. Nenhum card histórico precisa ser republicado. |

Nas referências de mídia, **101 assets existentes** usados pelos fluxos verificados correspondem a objetos registrados no Storage, incluindo todos os que o Tabletop referencia. Isso mede metadados. Nenhum arquivo binário foi baixado. Das 42 entradas de galeria, 40 passam pela regra atual de resolução. Duas entradas de galeria e três variantes antigas pertencem a **uma** ficha de jogador `legacy`, sem dono membro atual e sem token na mesa, numa campanha em preparação. Os três assets existem e pertencem à antiga ficha de origem. O acesso por essa origem fica fora do resolvedor automático atual. Preservar os cinco ponteiros e o isolamento é a disposição segura. Qualquer reativação da ficha deve usar o fluxo normal de reconciliação pelo proprietário. Nas outras fichas, zero registro observado com seleção ativa ou padrão fora da própria galeria, formato inválido ou entrada duplicada.

## Proposta de SQL para retenção de ataques combinados

Em ataques combinados, o dado confirmado possui `automaticCritical` booleano e um objeto `damageRoll`, com `isCritical` ausente por contrato do handler. O resultado SQL de `isCritical = 'true'` é `NULL` nesse ramo. O `NOT` conserva a linha. A consulta preservou a lógica de três valores da função instalada, confirmou os 91 casos exatos e separou a única rolagem legitimamente protegida. Os 91 comandos já têm tombstones e nenhum hash diverge. Os 4 triggers de retenção e bloqueio de replay estão ativos. Foram observados 187 tombstones de rolagem e 1.614 de Tabletop, com zero sobreposição entre tombstone de Tabletop e evento vivo.

A proposta SQL local em `supabase/reconciliation/combined_attack_retention.sql` modifica só a função de retenção. O novo ramo exige o formato de ataque combinado confirmado e um tombstone com o mesmo hash. A instalação é idempotente e não altera registros. Quando uma nova rolagem entrar no mesmo escopo, o gatilho normal poderá retirar linhas antigas comprovadas que já satisfizerem a política de retenção. Continuam protegidos os ataques avulsos com crítico pendente, as referências de iniciativa e ataque, as dependências de dano, os formatos ambíguos e os tombstones com hash divergente. Os arquivos estão fora de `supabase/migrations`. As sete pendências pertencem ao momento da verificação histórica.

Se houver aprovação para a correção, converta a proposta em migração versionada de uma manutenção separada e confira a definição da função no alvo. Combine com o proprietário a preservação dos resultados atualmente retidos antes de habilitar essa mudança no ambiente usado pelos jogadores. O rollback SQL local em `supabase/reconciliation/combined_attack_retention_rollback.sql` restaura a definição anterior sem mudar grants ou recriar o trigger. Resultados removidos depois de uma futura ativação não retornam com o rollback da função. Qualquer recuperação desses resultados exige plano de dados próprio que respeite idempotência e referências. Não execute uma limpeza avulsa dos 91 registros nesta etapa.

O teste local da proposta, em `tests/combined-attack-retention-reconciliation.test.mjs`, passou. Ele confirma que a instalação repetida e a compensação preservam os dados, que o novo ramo se limita aos ataques combinados comprovados e que o replay segue bloqueado. Também passaram **18 testes dirigidos** de cenas, vínculos, tokens, retenção, cartões, Realtime e permissões. Nenhum participante, card, cena, mídia ou rolagem de produção foi alterado para testar.

## Próxima autorização e domingo

1. Autorizar expressamente, se aceito, o registro **por equivalência atual** de `20261113120000`, `20261116120000`, `20261208120000` e `20261208121000`. Documentar essa disposição em separado da lista de execuções comprovadas.
2. Decidir `20261202120000` separadamente. A opção conservadora é resolver a divergência de retenção em janela própria antes de aceitá-la como equivalente. Outra opção exige aceitação explícita da exceção de retenção com a correção deixada para release futura. Nenhuma opção transforma os efeitos de dados antigos em uma execução histórica comprovada.
3. Se houver aprovação e evidência suficiente para as cinco, repetir a captura e o dry run padrão. Prosseguir só se ele listar as duas LOW EGRESS na ordem prevista. Uma migração nova da proposta de retenção deve ser tratada no seu próprio plano de manutenção, com sua própria autorização e verificação de dependências.

Para desfazer exclusivamente a reparação executada em 04/12, use o procedimento histórico acima e `recorded-versions.txt` como lista de reversão, em ordem inversa e após comparar `history-before.json` e `history-after.json`. Remova somente entradas inseridas neste lote que continuem sendo apenas reparações de metadados. Esse rollback de histórico também requer autorização.

Para domingo, mantenha `e7de81a` e a persistência desligada enquanto houver lacunas ou homologação pendente. A próxima sessão é em 06/12 e mantém a reserva preventiva de 100 MB sem presumir mudança de ciclo. **Impacto de recursos.** Os recibos e resultados desta etapa somam cerca de 0,88 MB de JSON local, com escopo distinto do Egress faturado. A execução usou reparação de metadados, consultas de leitura e testes locais, sem download de mídia, backfill, exclusão, alteração de RLS, publicação de Edge ou promoção de frontend.

## Registro das quatro versões por equivalência

Em 04/12/2026, o proprietário autorizou especificamente `20261113120000`, `20261116120000`, `20261208120000` e `20261208121000`. O fundamento foi a **equivalência do estado atual**, conforme as evidências anteriores. O registro não comprova que os comandos originais foram executados. Usei `migration repair --status applied` na CLI 3.4.0, um comando por versão, no projeto Mesa `vksrkkaeeeadhvikohyl`. A leitura posterior confirmou **39 entradas**, exatamente as quatro novas com as 35 anteriores intactas. `main` permanece em `e7de81a` e o candidato permanece em `15b3044`. Nenhum SQL histórico foi reaplicado. [Referência oficial da CLI](https://supabase.com/docs/reference/cli/supabase-migration-list)

Os recibos privados estão em `%LOCALAPPDATA%\MESA\maintenance\migration-reconciliation-2026-12-04\history-close-20261204-091758`. `approved-equivalence.json` registra o fundamento, o projeto e as quatro versões. `recorded-versions.txt` guarda somente as entradas novas. `history-before.json` tem SHA-256 `9DD9D3C59B66F9E34AE9EAE2FA882A73171DA1AEFB5DC2D253783363F28AE3F5`. `history-after.json` tem SHA-256 `C456334D3BF5C23E17705C3323FFCDFA39485D9E77C194B64AB05E8D3DFF5590`. Os snapshots anteriores do lote de 31 continuam disponíveis.

O dry run padrão retornou `DbPushMissingRemoteError` exclusivamente para a lacuna de retenção. O dry run diagnóstico com `--dry-run --include-all --skip-vault` listou **exatamente três pendências**, sem seeds nem roles.

1. `20261202120000_token_gallery_and_history_retention.sql`
2. `20261210121000_encounter_title_only_update.sql`
3. `20261210122000_low_egress_edge_context.sql`

O modo diagnóstico apenas enumera o plano. A ordem normal continua bloqueada. `--include-all` fica fora de qualquer comando de aplicação em produção. [Guia de migrações do Supabase](https://supabase.com/docs/guides/deployment/database-migrations)

## Baseline proposta para a última divergência

É seguro separar a reconciliação de metadados da correção de retenção, **se o proprietário aprovar expressamente uma baseline com exceção**. A decisão já tomada preserva os 91 resultados, os tombstones e as cinco referências de mídia legadas. A única escrita que essa aprovação adicional permitiria seria o registro de `20261202120000` no histórico. A CLI chama esse estado de `applied`. O registro de decisão em Git e o recibo da operação devem identificá-lo como aceitação do estado atual com ressalva, jamais como certificação integral da migração original. Não reaplicar o arquivo, cujos blocos históricos modificam galerias e eliminam resultados.

Antes de propor o registro, preserve a baseline de 39 entradas, o catálogo já guardado e o diagnóstico dos 91 casos. Vincule a exceção ao [backlog de retenção](../performance/OPTIMIZATION_BACKLOG.md#retenção-de-ataques-combinados) e mantenha os arquivos SQL de proposta e compensação fora da cadeia publicada. Após eventual autorização específica, confira novamente alvo e lista, registre somente `20261202120000` e confira 40 entradas. O próximo dry run padrão deve listar apenas `20261210121000` e `20261210122000`. A aceitação da baseline e a autorização de publicação do LOW EGRESS são decisões distintas.

O risco da baseline é apagar o contexto operacional: o histórico do Supabase, isoladamente, não distingue execução de equivalência, e o comportamento de retenção continuará divergente enquanto a exceção estiver vigente. A anotação versionada e os recibos são parte da condição de aceitação. Se a exceção não for aprovada, mantenha a versão pendente, o bloqueio de publicação e `e7de81a` no domingo. A alternativa é uma janela de manutenção para validar a correção compatível com a preservação dos 91 resultados e formalizar a baseline nessa janela.

A proposta local já testada continua como referência técnica, fora das migrações. Ela pode expirar os resultados existentes na próxima rolagem do mesmo escopo. Para cumprir a decisão de preservá-los, a futura migração independente precisa isolar um conjunto de exceção verificável para os 91 comandos e limitar a retenção corrigida aos demais. A definição e o plano de rollback desse ajuste exigem revisão e autorização na manutenção. Restaurar a função antiga não recupera resultados já expirados.

### Estimativa e impacto funcional

Os 91 resultados têm tombstone com hash correspondente. A permanência da linha mantém o resultado disponível para leituras autorizadas, com a idempotência preservada. `isCritical` está ausente no formato combinado e a comparação SQL devolve `NULL`, que impede a expiração nessas linhas. O [histórico recente do cliente](../../src/lib/roll-history.js) limita a consulta ao escopo e à quantidade solicitada, com cinco por padrão. Guardar as linhas, por si só, não as retransmite.

Um único agregado somente leitura de tamanhos sobre o recorte já comprovado encontrou **102.906 B** nos valores `result` e **121.568 B** no tamanho composto das linhas. São indicadores de armazenamento, sem contabilizar índices, TOAST, espaço livre de páginas ou WAL. A soma do texto JSON das linhas completas é **270.473 B**, referência para uma eventual leitura integral dos 91 resultados, antes de compressão e sem atribuição ao Egress faturado. Não há medição de aumento no tráfego normal nem estimativa mensal confiável a partir desses tamanhos. O agregado está em `retention-size-only.json`, sem resultados de rolagem, mídia ou chaves.

### Rollback do lote de quatro versões

Se houver autorização de rollback, confirme o mesmo projeto e compare `history-after.json` com o estado corrente. Reverta somente as quatro entradas do recibo, em ordem inversa, enquanto continuarem sendo apenas reparações de metadados. Confira o retorno às 35 entradas anteriores. As 31 versões do lote anterior e a pendência de retenção ficam fora desse rollback.

```powershell
$env:MESA_SUPABASE_REF = 'vksrkkaeeeadhvikohyl'
npx --yes supabase@3.4.0 migration repair 20261208121000 --status reverted --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 migration repair 20261208120000 --status reverted --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 migration repair 20261116120000 --status reverted --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 migration repair 20261113120000 --status reverted --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
```

**Impacto de recursos.** Quatro escritas de histórico, verificação de metadados e um agregado de tamanho. Nenhum download de mídia, alteração em dados de jogo, instalação de SQL corretivo, alteração de cache persistente ou deploy.

## Conclusão do histórico e do backend

Em 04/12/2026, com autorização específica do proprietário, registrei somente o metadado de `20261202120000` no projeto Mesa `vksrkkaeeeadhvikohyl`. O fundamento é uma **baseline com exceção conhecida de retenção**. Esse registro não comprova a execução integral do SQL histórico. O arquivo antigo não foi executado e a proposta local de correção continua fora da cadeia aplicada. Os **91 ataques combinados** e as **cinco referências legadas** ficaram preservados. Uma manutenção futura separada deverá proteger explicitamente o conjunto de 91 comandos antes de habilitar o novo comportamento de retenção, para evitar sua expiração indevida. [Backlog da exceção](../performance/OPTIMIZATION_BACKLOG.md#retenção-de-ataques-combinados)

O histórico passou de **39 a 40 entradas** após a baseline, com as 39 anteriores intactas. A primeira tentativa da CLI informou que a conexão direta exigia IPv6. Conferi as 39 entradas sem alteração e concluí a operação pelo pooler de sessão já vinculado ao mesmo projeto. O dry run padrão, sem `--include-all`, passou com exatamente duas pendências, na ordem publicada abaixo. [Conectividade IPv4/IPv6 do Supabase](https://supabase.com/kb/troubleshooting/supabase--your-network-ipv4-and-ipv6-compatibility-cHe3BP)

| Ordem | Migração aplicada | Validação individual após aplicar |
| --- | --- | --- |
| 1 | `20261210121000_encounter_title_only_update.sql` | A definição de `save_encounter_v2` coincide com o candidato. Assinatura, dono, privilégios e configuração de segurança preservados. As outras rotinas no recorte permaneceram iguais. |
| 2 | `20261210122000_low_egress_edge_context.sql` | `load_dice_context_v1`, `load_encounter_start_v2` e `start_encounter_v2` conservaram assinaturas e permissões. A nova `load_resource_action_context_v1` coincide com o SQL e concede execução ao `service_role`, sem acesso de `anon` ou `authenticated`. |

Usei um checkout de CLI isolado que continha somente a primeira pendência para a aplicação da Fase 1. No checkout completo, fiz outro dry run que listou exclusivamente a Fase 4 antes de aplicá-la. Ambos os planos tiveram o alvo de produção explícito, sem seeds, roles ou `--include-all`. A listagem final mostrou **42 entradas**, com zero divergências. O dry run posterior declarou o banco atualizado e retornou zero pendências.

Antes das alterações SQL foram guardadas as definições das sete rotinas relevantes e foram comparadas as quatro definições de compensação ao catálogo vivo. Os cinco testes locais dirigidos passaram, incluindo a transição com o handler antigo e a nova RPC, idempotência e rollback. No domínio oficial, `/app` seguiu em HTTP 200 com o bundle de `e7de81a`. Após o SQL e novamente após a publicação da Edge, os hashes dos 91 resultados e do JSON das cinco referências legadas permaneceram iguais. Os 91 tombstones continuaram com hash correspondente. Essas comparações usaram os IDs preservados e não dependeram de reclassificar por posição no histórico.

Republicação concluída exclusivamente para `game-action` do candidato `15b3044`. A função passou de **v10 para v11**, está `ACTIVE` e manteve `verify_jwt=true`. `dice-roll` continua em **v15** e as outras quatro Edge Functions permaneceram nas mesmas versões. Os preflights de `game-action` e `private-auth` retornaram HTTP 204 com a origem exata para produção e Preview. Uma chamada `POST` sem JWT recebeu HTTP 401. Esses testes confirmam disponibilidade, CORS e rejeição sem sessão. As operações autenticadas com perfis reais ficam na homologação manual. A v15 de `dice-roll` observada já estava em produção e seu handler não contém o ramo mais recente de rolagem auxiliar de rituais do repositório. A Fase 4 atualizou apenas os contratos SQL que a v15 já consome.

### Evidências e saldo

Recibos e snapshots privados em `%LOCALAPPDATA%\MESA\maintenance\migration-reconciliation-2026-12-04\backend-release-20261204-093426`. `approved-retention-baseline.json` registra a decisão. `history-before-baseline.json` e `history-after-baseline.json` guardam as entradas anteriores e posteriores à última reparação. `standard-dry-run-before-low-egress.json`, `dry-run-before-a.json`, `dry-run-before-b.json`, `applied-a.json`, `applied-b.json`, `migration-list-final.json` e `standard-dry-run-after-low-egress.json` registram a sequência. As consultas de preservação e o backup de rollback foram guardados separadamente. A CLI protegeu a extração completa dos artefatos remotos porque parte dos imports está fora de `supabase/functions`. O handler antigo de `game-action` pôde ser comparado a `e7de81a`, e o artefato privado de retorno foi gerado desse commit com configuração e dependências, sem credenciais.

Na nova captura do proprietário em 04/12, o painel mostrou **4,58 GB de 5 GB sem cache** e **0,11 GB de 5 GB com cache**, ambos sem excedente. Isso deixa aproximadamente **420 MB sem cache** e **4,89 GB com cache**. As reservas de 150 MB operacionais, 100 MB para domingo e 40 MB para homologação somam 290 MB, com cerca de 130 MB de margem nominal. Se mantida também a previsão de 10 MB de reconciliação e verificações, restam cerca de 120 MB. A decisão não presume renovação antes da sessão. O preflight teve corpo vazio e o teste de acesso sem JWT retornou 79 B de corpo. Nenhum binário foi baixado e esse volume não representa uma leitura de Egress faturado após a publicação.

### Rollback do backend e da baseline

Em caso de incompatibilidade da Edge, restaure primeiro `game-action` a partir do artefato de `e7de81a` da pasta privada, com `verify_jwt=true` e as origens atuais. Confira função ativa e CORS. Se o problema também exigir compensar o SQL, aplique como novas migrações revisadas as compensações **Fase 4, depois Fase 1**, preservando o histórico das aplicações e os dados. O frontend estável segue servindo o domínio oficial. [Runbook com comandos](RELATORIO_FINAL_MESA_LOW_EGRESS.md#26-rollback)

O rollback da baseline é independente. Se autorizado, compare a linha `20261202120000` atual com `history-after-baseline.json` e use `migration repair 20261202120000 --status reverted` somente no projeto confirmado. Isso removeria o metadado dessa versão e voltaria a criar uma lacuna histórica antes das versões LOW EGRESS. Os resultados e as referências de mídia ficariam preservados. Esse rollback de metadados não faz parte da compensação normal do backend.

## Verificação adicional para a promoção de `15b3044`

Em 04/12/2026, a homologação manual em mestre e jogador, desktop e celular, foi confirmada pelo proprietário. A verificação adicional de ritual encontrou um bloqueio no backend anterior à rodada. A leitura dos metadados confirmou `dice-roll` **v15**, com a mesma data de atualização da versão arquivada e JWT ativo. Reproduzi localmente o HTTP 400 da versão arquivada para pedido auxiliar de catálogo e de instância, antes de qualquer chamada ao banco. O código de `15b3044` respondeu HTTP 200 para ambos no mesmo teste. `game-action` permanece **v11**.

O último dry run padrão tem zero pendências e a correção necessária é a republicação dirigida de `dice-roll` já existente em `15b3044`, após autorização adicional. A homologação de rituais no Preview precede a retomada da promoção. Nessa verificação, o histórico de 42 entradas, a baseline de retenção e o rollback SQL do backend foram preservados. As últimas verificações de dados continuam registrando os 91 ataques e as cinco referências legadas intactos. O deploy estável `e7de81a` segue como versão oficial. [Resultado da verificação e procedimento](RELATORIO_FINAL_MESA_LOW_EGRESS.md#30-verificação-antes-da-promoção)

## Verificação após a republicação de dice-roll

A autorização adicional de 04/12/2026 resultou na republicação exclusiva de `dice-roll` de `15b3044`, da v15 para a **v16**, ativa com JWT obrigatório. As outras funções, incluindo `game-action` v11, conservaram versões e configurações. A leitura do histórico confirmou **42 versões locais e remotas idênticas**, sem pendências. O último dry run padrão ficou vazio antes da troca de código da função. A consulta de preservação após a publicação retornou os **91 ataques combinados**, as **91 proteções contra reenvio** e as **cinco referências legadas** com os mesmos digests.

A baseline com exceção, os recibos anteriores e as compensações SQL continuam válidos. O rollback da função usa o pacote privado de `9a6d077`, com handler e entrypoint conferidos contra a v15. O proprietário confirmou que as rolagens de ritual do catálogo, ritual salvo e rolagem comum registraram uma entrada cada no Preview, como mestre e jogador. O frontend oficial permaneceu em `e7de81a` e a origem exata do Preview segue liberada até concluir a validação. [Validação e rollback da dice-roll](RELATORIO_FINAL_MESA_LOW_EGRESS.md#31-republicação-dirigida-da-dice-roll)

## Fechamento após a promoção

A Vercel confirmou o frontend `15b3044` no domínio oficial em 04/12/2026. O proprietário validou a aplicação com mestre e jogador e confirmou a persistência desligada. A origem temporária do Preview foi removida, com preflight **204** na origem oficial e **403** na origem removida. A consulta após a promoção retornou **42 versões locais e remotas idênticas**, sem pendências, e confirmou a preservação dos **91 ataques combinados**, das **91 proteções contra reenvio** e das **cinco referências legadas**, com digests idênticos aos anteriores. A promoção do frontend manteve a baseline com exceção e os recibos de reconciliação. A divergência de retenção continua registrada para manutenção independente. [Publicação definitiva](RELATORIO_FINAL_MESA_LOW_EGRESS.md#32-publicação-definitiva)

A ativação posterior da Fase C, em 04/12/2026, alterou a flag de build no frontend e retirou a origem temporária específica dessa homologação. O histórico e as Edge Functions foram preservados. A baseline, os registros protegidos e os rascunhos locais de retenção permanecem fora do procedimento de ativação. [Ativação e rollback da Fase C](RELATORIO_FINAL_MESA_LOW_EGRESS.md#34-ativação-definitiva-da-fase-c)

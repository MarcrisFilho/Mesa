# Exclusão definitiva de campanhas

Esta correção é posterior à Etapa 11. A migração incremental é `supabase/migrations/20261112120000_campaign_deletion.sql` e a função nova é `campaign-deletion`. As migrações anteriores não foram alteradas. A RPC antiga `delete_empty_campaign` permanece para compatibilidade, mas a interface usa exclusivamente o novo fluxo.

## Estratégia de preservação

- Cada `campaign_characters` de tipo `player_character` gera uma **nova** ficha pessoal do mesmo `owner_id`. A cópia de campanha não guarda o estado do original no ingresso; por isso, não existe prova suficiente para sobrescrever uma ficha pessoal que pode ter evoluído separadamente. Um índice único na origem preservada impede duplicação por repetição do comando.
- São copiados o `sheet_data` completo, nome, regras, observações completas (`preserved_campaign_notes`) e as instâncias de inventário com seus snapshots, estado e modificações. As observações longas são exibidas em modo de leitura; o campo `concept` usa os primeiros 1.000 caracteres, limite já existente.
- Uma Criação exclusiva da campanha que sustenta um item vira uma Criação pessoal privada baseada no snapshot **da instância**, não na versão atual do mestre. Apenas imagens com visibilidade `target` de uma Criação com visibilidade `campaign` são copiadas. Imagens `target` ligadas diretamente à ficha do jogador também são copiadas. Materiais privados do mestre, NPCs e criaturas não são transferidos.
- A ficha original e as fichas de outras campanhas não são alteradas. Propriedade ausente ou ambígua e vínculos externos incompatíveis interrompem a preparação.

## Fases e falhas

1. `begin_campaign_deletion` confirma nome, revisão, mestre proprietário, conta ativa, contratos e referências; bloqueia transacionalmente as fontes e registra um plano único por campanha e comando. Triggers bloqueiam alterações posteriores em fichas, inventário, Criações e imagens durante a preparação.
2. A Edge Function autentica o JWT, revalida papel e propriedade, reserva uma cópia por vez por até cinco minutos, copia cada imagem necessária para caminho privado do jogador e compara SHA-256 do objeto de origem e do destino. Cada confirmação é persistida. Falhas liberam a reserva; uma interrupção abrupta permite retomada após sua expiração. Cancelamento durante uma cópia ativa é recusado.
3. `finalize_campaign_deletion` usa uma transação PostgreSQL: verifica o plano, insere as fichas e dependências pessoais, remove históricos exclusivos com FK `SET NULL` e exclui a campanha e dependências `CASCADE`. Qualquer falha da transação mantém a campanha e não confirma as fichas parciais.
4. A Edge Function remove os arquivos antigos do Storage e verifica sua ausência. `complete_campaign_deletion` só marca a operação como concluída após essa limpeza. O painel do mestre mostra operações pendentes, inclusive quando o registro da campanha já saiu do banco.
5. Antes da fase 3, **Cancelar preparação** remove as cópias físicas preparadas, verifica a ausência e descarta o plano. Se a fonte mudar por intervenção externa, cancelar e iniciar uma nova preparação. Após a fase 3, a única ação segura é concluir a limpeza pendente.

PostgreSQL e Storage não formam uma transação distribuída. Uma falha de Storage pode deixar uma operação pendente e retomável. Não tratar `cleanup` como conclusão. Arquivos já copiados podem permanecer temporariamente se a preparação for abandonada sem cancelamento; o plano conserva todos os caminhos necessários para a limpeza posterior.

Se a conta do mestre for desativada durante uma operação, as RPCs interrompem a continuidade. O trabalho pendente permanece registrado para revisão administrativa ou reativação autorizada; a função não concede a outro mestre acesso à campanha.

## Implantação manual, nesta ordem

1. Conferir no projeto Supabase real se as migrações até `20261111120000_tabletop.sql` e a correção manual de `game_actions` estão presentes. **Não reexecutar** migrações 1–11 por causa de lacunas no histórico do SQL Editor. Conferir backup e dependências de Storage antes de uma operação destrutiva.
2. Aplicar **uma vez** `supabase/migrations/20261112120000_campaign_deletion.sql` no SQL Editor. O script está envolvido em `BEGIN`/`COMMIT` e reconcilia a constraint de `game_actions` com `num_nonnulls(...) <= 1`, mantendo a correção da exclusão individual.
3. Publicar a Edge Function `campaign-deletion` com `verify_jwt = true` e as mesmas variáveis administrativas/origens usadas pelas funções existentes. A chave secreta permanece somente no servidor. Publicar o frontend correspondente depois da função.
4. Homologar com contas reais autorizadas: campanha vazia e campanha com jogadores, fichas divergentes, itens, retrato e imagem de Criação; verificar biblioteca de cada jogador, integridade da outra campanha, arquivos no bucket e retomada após uma falha controlada. Não usar personagens ou imagens fictícios em produção sem identificá-los como teste.

## Limites da validação local

Os testes de banco usam PGlite e mock local de `auth`/`storage`; os testes da Edge Function usam objetos simulados. Isso verifica sintaxe e lógica executadas localmente, **não** comprova políticas, API, Storage ou concorrência no Supabase hospedado. A migração e a função não foram executadas nem publicadas remotamente por esta tarefa.

## Correção da retomada sem imagens

Na homologação posterior, um job em `copying` com zero imagens pendentes apresentou `Cannot read properties of null (reading 'replace')`. O teste SQL local confirmou que `claim_campaign_file_copy` retorna um composto nulo nesse caso, e o SDK de Storage reproduziu a mensagem exata ao receber `download(null)`. A Edge Function agora reconhece somente `null` ou um registro composto com campos essenciais presentes e todos os campos nulos como ausência de arquivo e chama `finalize_campaign_deletion`; registros incompletos causam erro seguro antes de acessar Storage. Falhas informam fase e RPC nos logs sem tokens ou caminhos privados. A forma exata da resposta do PostgREST hospedado ainda depende de nova homologação.

Esta correção altera apenas a Edge Function. Com a migração já aplicada, publicar a versão corrigida da função e, usando a conta do mestre proprietário, escolher **Retomar operação** na página da campanha. Se a ficha ou a campanha tiver mudado depois do início do job, a verificação de integridade impedirá a finalização; não force a exclusão por SQL. O frontend e o esquema do banco não precisam ser reaplicados para esta correção.

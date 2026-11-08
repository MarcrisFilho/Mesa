# Tabletop simplificado

## Modelo

A migração 20261113120000_tabletop_scene_simplification.sql é incremental e deve ser aplicada depois das migrações 11 e 12. Ela mantém cenas, mapas, tokens, posições, passagens, marcadores e históricos existentes. Se houver mais de uma cena ativa legada em uma campanha, mantém ativa a mais recente e devolve as outras à preparação. Um índice único parcial impede duas cenas ativas na mesma campanha.

O mestre usa a RPC activate_tabletop_scene. Ela verifica a conta e a propriedade da campanha, bloqueia a linha da campanha para serializar duas abas, recusa campanhas com exclusão definitiva em andamento, desativa a cena anterior e ativa a escolhida na mesma transação. A RPC atualiza a revisão da campanha para avisar os clientes via Realtime. Repetir a ativação da mesma cena não altera a revisão. A organização da lista usa order_tabletop_scene.

Jogadores consultam somente cenas ativas; a política RLS também impede leitura direta das preparadas. O mestre pode consultar e editar as próprias cenas. O acesso individual, as passagens e os marcadores deixam de ter permissões de uso para authenticated, mas seus dados permanecem no banco. A exclusão de cena vazia agora recusa uma cena ativa.

O cliente escuta atualizações da campanha e refaz a consulta autorizada das cenas. Ao reconectar ou voltar à aba, consulta novamente; há uma verificação periódica de recuperação. Nenhum dado de cena preparada é usado como payload de sincronização para jogadores. A publicação supabase_realtime passa a incluir campaigns, quando disponível. Se o Realtime do projeto estiver desativado, a atualização depende da verificação periódica.

Os mapas continuam em mesa-images, com visibilidade privada, URL assinada temporária e autorização determinada por private.can_view_tabletop_scene. Uma URL emitida antes da troca pode permanecer válida até expirar; a página descarta o mapa anterior ao mudar de cena.

## Implantação manual

1. Concluir ou cancelar todos os jobs de exclusão definitiva de campanha pendentes. A nova migração recusa execução enquanto houver job em copying, aborting, finalizing ou cleanup. Isso evita alterar fontes congeladas e o fingerprint do job.
2. Conferir a migração 11 e a migração 12 no histórico do projeto de destino. Aplicar **somente** 20261113120000_tabletop_scene_simplification.sql no SQL Editor.
3. Publicar o frontend atualizado. Nenhuma Edge Function precisa ser publicada por esta reformulação.
4. Homologar com contas de mestre e jogador: ativação entre duas abas, cena preparada inacessível ao jogador, troca automática, mapa privado, tokens, rolagem e combate. Confirmar que Realtime está habilitado no projeto e que campaigns e tabletop_scenes constam na publicação.

Os testes locais usam PGlite e não comprovam o Realtime, Storage, RLS ou a concorrência no Supabase hospedado. O CSS tem regras para desktop, notebook e tablet, mas a aparência nessas larguras ainda requer inspeção visual com contas reais.

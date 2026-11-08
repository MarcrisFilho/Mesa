# Central do Mestre — Etapa 09

**Atualização posterior:** a interface de exclusão descrita abaixo foi substituída pelo fluxo de [exclusão definitiva de campanhas](EXCLUSAO_CAMPANHAS.md). A RPC `delete_empty_campaign` permanece apenas para compatibilidade.

## Arquitetura e implantação

A página `/campanhas/:id` usa as tabelas existentes de campanhas, membros, convites, fichas vinculadas, Criações, segredos e arquivos. A migração incremental `20261109120000_master_center.sql` acrescenta estado e revisão da campanha, origem de instâncias de NPC/criatura, sessões, pistas, revelações, encontros, combatentes e eventos. A ficha pessoal continua independente da cópia da campanha. O mestre edita a mesma ficha usada no restante do aplicativo; mudanças de recursos seguem a Edge Function `game-action`.

**Não foi executada migração remota.** Antes de usar a Central num projeto Supabase, revisar e aplicar, na ordem, as migrações locais das Etapas 06, 07 e 08 e depois a 09. Confirmar também o bucket privado `mesa-images`, as políticas de Storage da fundação, as Edge Functions `dice-roll`, `game-action` e `character-progression`, o hook de Auth privado e as variáveis publicáveis do frontend. Não colocar service_role no navegador. Conferir no projeto a publicação `supabase_realtime`; a migração adiciona apenas tabelas de leitura protegida por RLS quando essa publicação existe. O servidor de Realtime precisa estar habilitado no projeto para a sincronização automática. A interface refaz consultas autorizadas ao receber eventos e ao voltar à aba; o banco continua sendo a fonte de verdade.

## Permissões e operações

- Apenas a conta dona da campanha com papel `master` ou `admin` pode administrar seus registros. `admin` não recebe acesso irrestrito a campanhas alheias.
- O diretório de convites pesquisa apenas contas `player` ativas por prefixo e devolve no máximo 20 resultados ao dono da campanha. Convites gerais antigos continuam válidos. Convite direcionado só pode ser aceito pela conta indicada. Campanha arquivada não aceita ingresso.
- `remove_campaign_member` é transacional e idempotente por `command_id`; desvincula a cópia da ficha do jogador removido, sem tocar no personagem original.
- `create_campaign_session` grava a sessão, a nota privada e o evento em uma transação, com repetição segura por `command_id`. Jogadores só leem sessões concluídas e compartilhadas; o planejamento fica em `entity_secrets`, fora da linha pública.
- Pistas preparadas são privadas. `reveal_campaign_clue` salva um snapshot para toda a campanha ou para um membro específico. A imagem privada só recebe URL assinada para usuário autorizado. Edição posterior da pista não reescreve uma revelação já feita.
- NPCs e criaturas são instâncias de `campaign_characters`; a importação de um modelo de Criações copia o documento mecânico. O segredo de cada instância fica em `entity_secrets` e pode ser editado na Central.
- Encontros guardam estado, ordem, rodada, turno e revisão. `set_encounter_initiative`, `set_encounter_order` e `command_encounter` validam vínculo, revisão e repetição de comando. Participantes ocultos e eventos privados dependem de RLS, não da ocultação visual.
- A exclusão definitiva via `delete_empty_campaign` exige nome e revisão e recusa campanhas com dependências. Arquivar mantém os dados.

## Verificações e limites

`tests/master-center-db.test.mjs` aplica as migrações no PostgreSQL local via PGlite e verifica isolamento entre contas, sessão privada, revelação direcionada, encontro, idempotência, convite direcionado, arquivo/reabertura, remoção de participante e independência de duas instâncias de criatura e da ficha pessoal. Isso **não** comprova o funcionamento em um Supabase remoto, no Storage real nem no Realtime hospedado. A interface foi compilada localmente; os fluxos de ponta a ponta com contas reais continuam pendentes.

O painel reutiliza as fichas existentes para PV, PE, SAN, condições, efeitos e progressão. A ordem de iniciativa é decisão explícita do mestre; não há desempate automático presumido. O avanço do encontro não diminui durações de efeitos automaticamente: o controle manual permanece na ficha até que a semântica da regra esteja configurada e testada. A imagem de capa e pistas usam arquivos privados com URLs curtas. A biblioteca de Criações existente continua responsável pelo editor e pelos pedidos de compartilhamento. O histórico combina eventos da Central, ações de recursos e rolagens autorizadas, limitado aos 100 registros mais recentes de cada origem; auditoria histórica completa exigirá paginação no servidor. O tabletop visual permanece para a etapa 11.

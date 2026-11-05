# Etapa 02 — fichas, Criações e imagens

Estado: implementação local para revisão, sem implantação. Data: 05/11/2026. O proprietário informou produção e sete contas em funcionamento; esta entrega não repetiu logins nem alterou contas. UI Dark Occult, rotas, Auth, Edge Functions e migrations 001–003 foram preservadas.

## 1. Auditoria de partida

Lidos README, LICENCIAMENTO, DECISOES, AUTH_PRIVADA, AUDITORIA_0.1, REDESIGN_ETAPA_01 e as 22 páginas do Documento Mestre (extração de texto com pypdf). A especificação de contas do PDF foi substituída por CHG-001; a solicitação atual determina a ordem fichas → motores futuros → tabletop por último. Nenhum texto oficial de regra ou fórmula foi incorporado.

O banco anterior tem sete tabelas públicas: profiles, managed_accounts, characters, campaigns, campaign_members, campaign_invites e campaign_characters. Originais pertencem a owner_id; join_campaign_by_code copia name/concept/sheet_data para uma linha independente. Grants por coluna impedem trocar proprietário, UUID, origem e campanha. Somente o mestre edita a ficha vinculada; o jogador lê sua própria instância enquanto membro. NPCs/criaturas são linhas privadas do mestre.

sheet_data atualmente exige apenas objeto JSONB. O frontend usa resources.pv.current/max (número ou null), preserva outros campos raiz no editor da campanha e cria entidades com `{}`. CharacterPage edita name/concept/ruleset, sem ficha completa. Não existem fórmulas oficiais, inventário relacional ou imagens de entidades nessa versão.

002 exige managed_accounts.active e ausência de must_change_password nas tabelas de jogo. account_ready/can_master consultam estado atual, não claims editáveis. is_campaign_master exige papel admin/master **e propriedade da campanha**. Admin não é um superusuário dos conteúdos. Funções SECURITY DEFINER anteriores usam search_path vazio e EXECUTE restrito. O ingresso por convite valida proprietário e regras, bloqueia o convite e copia a ficha na mesma transação.

003 remove apenas mesa_managed_creation e private.require_managed_creation. Portanto o trigger de bloqueio de signup descrito anteriormente em AUTH_PRIVADA **não existe mais**. A proteção depende do signup desativado no serviço, hook de tokens e autorização por managed_accounts. Esta etapa não muda essa decisão nem a configuração Auth. Um usuário Auth sem conta gerenciada continua sem dados de jogo e sem token emitido pelo hook. O catálogo não certifica a configuração externa de signup/hook.

### Inspeção remota somente de leitura

Executados `npx --no-install supabase migration list --linked` (CLI 3.0.0, aviso de preferência por --remote) e `supabase db query --remote --read-only` para catálogos. Não foram lidos registros de personagens, senhas, e-mails ou contas; não foram executados db push, reset, repair ou DDL remoto.

Resultado do histórico: **001, 002 e 003 aparecem somente na coluna local; nenhuma na remota**. Aplicação manual foi informada pelo proprietário. Isso não significa ausência das tabelas: a inspeção confirmou as sete tabelas com RLS, 26 políticas públicas e ausência do trigger removido por 003.

Comparação com replay isolado 001→002→003: mesmas 48 colunas/defaults/nullabilidade, mesmas 26 políticas e 18 grants por coluna; hashes das definições das 13 funções de aplicação coincidem. As 38 constraints remotas coincidem; o PostgreSQL embarcado também lista NOT NULL como constraints nomeadas, diferença de versão do catálogo, sem diferença na nullabilidade. O remoto contém ainda rls_auto_enable, função de infraestrutura fora das migrations de aplicação. ACLs das tabelas confirmam authenticated com SELECT/DELETE conforme a baseline e escrita somente nas colunas autorizadas; sem TRUNCATE para authenticated. Há grants de infraestrutura para service_role, que não equivalem às permissões de usuários. information_schema.table_privileges não expôs grants ao papel da consulta; a conferência usou pg_class.relacl e pg_attribute.attacl.

Isso é inspeção de metadados, não teste de exploração REST, Auth ou RLS remoto. O inventário reutilizável está em supabase/audit_foundation.sql. A reconciliação final deve ser repetida antes de implantar, pois produção pode mudar.

## 2. Decisão: arquitetura híbrida

JSONB mantém a ficha, mecânicas extensíveis e efeitos próximos de seu agregado. Colunas e tabelas relacionais controlam identidade, propriedade, campanha, referências, permissões e mídia. Não há uma tabela por atributo, perícia ou tipo de item.

| Estrutura | Responsabilidade e relacionamentos |
| --- | --- |
| characters / campaign_characters | Mesmo UUID e sheet_data; acrescentado revision. Nenhum JSON existente transformado. |
| campaigns.rules_config | Contrato opcional de versão/módulos/opções. rule_pack antigo continua filtro grosseiro de compatibilidade. |
| creations | Modelo pessoal (campaign_id nulo) ou de campanha; author_id, document, visibility, revision, datas e origem opcional em share. |
| creation_shares | Oferta congelada de criação pessoal a campanha da qual o autor participa; FK da origem, snapshot e revisão capturados pelo banco, status. |
| content_instances | Conteúdo de exatamente uma ficha pessoal OU uma ficha vinculada; snapshot, quantidade, equipado, estado, ajustes e proveniência. |
| entity_secrets | Notas separadas para exatamente uma criação ou ficha de campanha; nunca compartilhadas por SELECT de outra tabela. |
| media_assets | Referência de imagem ligada a exatamente um personagem, ficha vinculada, campanha ou criação; UUID, caminho, MIME, tamanho e visibilidade. |

Cinco novas tabelas públicas. As FKs são reais; índices cobrem escopos, origens e destinos. Exclusão de destino remove metadados dependentes. Exclusão de criação fonte ou share zera apenas a referência de proveniência, preservando snapshots. Autor de criação não muda por edição; não há exclusão automática de usuário Auth nesta etapa. A FK de autor exige tratar retenção/exportação antes de apagar contas.

## 3. Contratos e ficha v1

src/domain/contracts.js é a fonte dos contratos e do validador JS. scripts/sync-contracts.mjs incorpora uma representação deduplicada no SQL; `--check` detecta divergência. O banco valida o mesmo subconjunto de JSON Schema: type, enum, propriedades, campos obrigatórios, limites, pattern, items, not e oneOf. Não é um interpretador de todo JSON Schema nem aceita schemas enviados pelo usuário. Os $ref gerados apontam somente para constantes internas. Não há eval/new Function nem execução de fórmulas.

Exemplos completos válidos e inválidos estão em [contratos-etapa-02.exemplos.json](contratos-etapa-02.exemplos.json). Os testes leem esse arquivo e conferem os resultados tanto no JS quanto no PostgreSQL; todos os exemplos são fictícios e não reproduzem conteúdo dos livros.

Payloads novos têm limite de 256 KiB na representação JSON do PostgreSQL, limites de listas/mapas/texto e números finitos limitados por proteção técnica, **não pelas regras do RPG**. A verificação JS usa JSON compacto e serve de antecipação; perto do limite, espaços da representação PostgreSQL podem fazer o banco rejeitar um payload aceito no cliente. O banco é a validação final. Chaves perigosas de protótipo são recusadas. Propriedades desconhecidas são recusadas fora de extensions/maps declarados. Valores extras são escalares limitados; ampliar tipos estruturais exige nova versão de contrato.

Ficha v1:

- Identidade: nome/conceito continuam nas colunas existentes; retratos são media_assets. identity guarda história, aparência, idade opcional, origem, classe, trilha, NEX, patente, afinidade e notas. Não duplicar name/concept em JSON. Na instância, notes é o conceito/notas compartilhadas legado; nunca segredo do mestre.
- Attributes: agility, strength, intellect, presence, vigor, cada qual com base e modificadores. Ausência/null indica não configurado; não se calcula default oficial.
- Skills: ID/nome/atributo/treinamento/bônus/penalidade/modificadores temporários. Lista aberta, sem catálogo fechado.
- Resources: mapa aberto; pv/pe/sanidade podem conter current/max/temporary/enabled/label. Recursos alternativos são chaves próprias, ativadas pelo módulo escolhido. Não presumir coexistência nem fórmula do suplemento.
- Combat: defesa, bloqueio, esquiva, deslocamento, resistências, proteções, proficiências, ataques, dados, crítico e condições.
- Progression: eventos manuais com tipo, data, escolhas versionadas, alterações de recursos e notas. Origem/classe/trilha/poder paranormal são categorias de escolhas, não conteúdos predefinidos.
- Effects, conditions, annotations, modules e extensions completam a ficha. Inventário, poderes e rituais usados são content_instances; não criar outro inventário v1 no JSON. Dados antigos com inventário livre continuam intactos e precisam de conversão explícita futura.

schema_version indica formato; rules.system/version/modules/options indica regras escolhidas; revision indica edição da entidade. Não confundir esses três conceitos. Não há catálogo global mutável: cada agregado guarda a seleção de regras. Alterar uma seleção não altera outras fichas nem recalcula nada. Um futuro migrador deverá comparar ruleset/rule_pack com a seleção detalhada e pedir decisão explícita. Hoje o banco valida a estrutura, não a compatibilidade semântica dos módulos ou regras oficiais.

### Compatibilidade e conversão futura

Sem schema_version, sheet_data permanece legado e livre. A migração não faz UPDATE/backfill dos registros. Validação v1 ocorre ao inserir/alterar um payload versionado; versões desconhecidas são recusadas. Payload legado inalterado continua editável nos campos de identidade. Depois de adotar v1, não se pode simplesmente apagar schema_version para evitar validação. O teste compara todas as colunas antigas antes/depois, incluindo JSON, UUIDs, owners e campanhas.

Não ativar conversão em massa antes da UI da Etapa 03. Para cada conversão futura: exportar payload original/revision, mapear somente campos conhecidos, apresentar campos não mapeados, preservar backup privado, validar e salvar com pré-condição de revision. Não descartar campos desconhecidos nem transformar silenciosamente inventário legado em novas linhas. Nenhum conversor automático foi entregue.

## 4. Criações, compartilhamento e instâncias

document contém schema_version, name, type, description, elemento opcional, secondary_elements, rules, origin opcional, mechanics e effects. Autor, UUID, escopo, revisão e datas ficam em colunas. Sem paranormal: omitir element ou usar realidade; nenhuma afinidade é inferida. Valores aceitos: morte/sangue/conhecimento/energia/medo/realidade.

Mecânicas têm contratos próprios para weapon, equipment, item, ritual, power, ability, curse, modification, npc e creature. Armas comportam dano estruturado, alcance, crítico, modificações e maldições; rituais comportam círculo, execução, alvo, duração, resistência, custos e variações; poderes/habilidades têm pré-requisitos, custos, ativação, duração, efeitos passivos/ativos e limites; maldições/modificações têm aplicação/compatibilidade, benefícios, penalidades e condições. NPCs/criaturas reutilizam os campos de ficha; usam rules/schema_version do documento externo, sem segunda fonte de versão. Informações secretas vão para entity_secrets. Outros tipos (por exemplo custom:tool) usam fields/properties/extensions validados, sem bloquear expansão ao catálogo inicial.

Fluxo de compartilhamento persistível:

1. Autor membro insere creation_id/campaign_id em creation_shares. Trigger captura documento e revisão; autor não pode fornecer snapshot ou status.
2. Mestre da campanha lê a oferta e altera status para approved/rejected. Outros jogadores não veem ofertas. O mestre não ganha acesso ao original.
3. Mestre insere creations com campaign_id/source_share_id. O banco exige oferta aprovada da mesma campanha e copia o snapshot. Cópia nasce privada.
4. Edição do original, nova aprovação/rejeição ou exclusão da oferta não modifica cópias já feitas. Revogar oferta não recupera cópias autorizadas previamente; comunicar isso na UI futura.

Criação de campanha pode ser marcada visibility=campaign para leitura de membros; edição é sempre do mestre. Não existe compartilhamento público. Author é autoria, não permissão de editar qualquer campanha.

Instâncias guardam snapshot completo, quantity, equipped, state, modifications, curses, adjustments e notes. Com source_creation_id, o banco captura a criação/revisão autorizada; personal exige modelo pessoal próprio, campanha exige modelo da mesma campanha. Sem fonte, aceita conteúdo manual válido. Atualizações não podem substituir snapshot nem reatribuir destino; personalizações ficam em ajustes da instância. Exclusão da fonte mantém snapshot. Histórico de alterações ainda não foi implementado.

O ingresso existente por convite passa a copiar também as content_instances pessoais em sua transação, através de trigger adicional invoker. Proveniência source_instance_id fica registrada, sem dependência mutável do inventário original. Nenhum inventário de ficha já vinculada é retroativamente preenchido. O trigger herda o contexto da RPC existente; não cria nova função SECURITY DEFINER.

## 5. Efeitos e rolagens

Efeito declara ID, fonte/versionamento, alvo (atributo/perícia/defesa/ataque/dano/deslocamento/recurso máximo/resistência), operação, valor, tipo de bônus, gatilho, duração, condições, prioridade, acumulação e ativo. Operações: add, subtract, multiply, replace, minimum, maximum, modify_dice. As seis primeiras exigem número; modify_dice exige objeto count/sides/modifier e rejeita value. Condições usam comparação declarativa. Strings são rótulos/dados, nunca código. Cada bloco de efeitos tem contexto (geral, passivo, ativo, variação etc.); um motor futuro deverá escolher explicitamente os blocos aplicáveis, sem aplicar todas as listas indistintamente.

O contrato roll é serializável: IDs de personagem/campanha/ator/comando, instante, tipo, regras/versionamento do motor, expressão estruturada de dados, resultados individuais, selected verdadeiro/falso (descartados), modificadores e fontes, resultado final, revision da ficha e visibilidade. Não há tabela/API de gravação de rolls nesta etapa: isso evita aceitar resultados arbitrários do navegador como oficiais.

Futuro serviço autoritativo deve autorizar a entidade e regras fixadas, gerar dados no servidor, verificar limites/resultados individuais, determinar seleção, calcular total, obter actor_id/horário no servidor e gravar evento imutável com command_id único na mesma transação da ação. Não confiar em result ou fontes enviados pelo cliente. Retentar comando não pode rolar novamente. O contrato valida formato, não prova que o resultado é correto; não há gerador ou motor implementado.

## 6. Imagens e Storage

Bucket privado mesa-images, PNG/JPEG/WebP, limite de 5 MiB (5.242.880 bytes) por arquivo. O limite global do projeto deve permitir esse valor; prevalece o menor limite. A migração falha se o bucket já existir, para impedir alteração silenciosa de bucket real. Neste caso comparar configuração e preparar ajuste revisado, sem apagar arquivos.

media_assets registra metadados e destino, nunca base64/bytes/URL assinada. Caminho gerado: `<uploaded_by UUID>/<asset UUID>.<png|jpg|webp>`. O cliente não fornece caminho arbitrário, UUID ou uploader. Somente proprietário da ficha pessoal ou mestre do destino registra/upload/remove; permissão segue o destino, não apenas o primeiro segmento do caminho. Visibility private é o default; target permite apenas quem já lê o destino. Para capa de campanha, membros podem ler quando target. Para NPC privado, membros continuam sem acesso mesmo com target.

Policies exigem caminho exato registrado, conta pronta e autorização atual. Guards RESTRICTIVE impedem que uma policy permissiva genérica já existente abra este bucket. Anon é negado. UPDATE/move/upsert de objetos são recusados; substituição deve usar nova reserva de asset e novo caminho. DELETE exige editor, inclusive quando membro tem SELECT. Não se alteram grants globais ou o restante dos buckets de Storage.

Fluxo da próxima etapa: reservar metadados → upload por Storage API → verificar sucesso/arquivo → usar ID do asset no estado da tela → retirar arquivo anterior pela API → remover seu metadado. Mais de um asset por slot permite variantes/retentativas; a UI deve escolher explicitamente o asset confirmado (não presumir que o registro mais recente já possui arquivo). Não foi criada seleção persistida de retrato ativo entre variantes, nem upload/assinatura/limpeza em background; na primeira UI é possível limitar a um asset confirmado por slot até adicionar seleção explícita.

Leitura por download autenticado ou URL assinada curta gerada sob RLS. Não salvar URL assinada no banco. URL já emitida pode continuar válida até expirar mesmo após bloqueio/revogação: usar TTL curto (por exemplo 60 segundos), não expor dados altamente sensíveis via links longos. Armazenar/cachear somente ID, bucket e path permanentes.

Compartilhar criação/ficha não compartilha automaticamente imagem pessoal. Snapshot JSON não contém URL ou asset privado. Uma futura cópia de imagem autorizada deve criar novo asset/caminho no destino e copiar bytes via Storage API, para manter independência e não vazar o acervo original. Nesta etapa uma instância pode nascer sem retrato; isso não apaga o original.

Limites MIME/tamanho de bucket são aplicados pelo serviço; byte_size/mime_type da reserva são declarações do cliente, **não atestação dos bytes**. Antes de abrir uploads na UI, validar assinatura real, dimensões/pixels e decodificar/reencodar imagem em processamento confiável. Não habilitar SVG/HTML. Compressão/miniaturas e validação do conteúdo binário estão pendentes.

Limpeza: remover arquivos sempre via Storage API, nunca DELETE SQL em storage.objects. Uma futura rotina administrativa deve comparar objetos com media_assets, distinguir reserva sem upload de objeto sem referência, aguardar janela de segurança (sugestão 24h), registrar plano e apagar somente órfãos confirmados. Cascata de metadados após excluir entidade não apaga bytes. Essa rotina não está implementada. Cotas agregadas propostas: 100 MiB por biblioteca pessoal e 250 MiB por campanha, revisadas contra o plano real; precisam de reserva atômica por escopo e liberação após falha/exclusão. Só o limite individual foi implementado. Não prometer prevenção de esgotamento de Storage antes dessas cotas/rate limits.

## 7. Autorizações e concorrência

| Operação | Pessoal | Campanha |
| --- | --- | --- |
| Ler criação | Autor | Mestre; membros somente se revelada |
| Criar/editar/remover criação | Autor ativo | Mestre proprietário com role válida |
| Editar ficha/instância de item | Dono do original | Mestre; jogador só lê sua própria ficha vinculada |
| Ler segredo | Editor da criação | Mestre, nunca jogador por compartilhar ficha |
| Ofertar criação | Autor membro | Mestre aprova; autoria preservada |
| Enviar/remover imagem | Editor do destino | Mestre do destino |
| Ler imagem | Editor; leitores do destino se target | Segue leitura autorizada do destino |

Todas as cinco tabelas têm RLS e política restritiva account_ready. Grants de INSERT/UPDATE são por coluna; não permitem forjar author_id/uploaded_by/status inicial/snapshot de share/proveniência/UUIDs. Sem grants anon ou TRUNCATE. Helpers novos usam invoker e search_path vazio; funções trigger não têm EXECUTE concedido ao frontend. Nenhuma chave é adicionada ao cliente. Backend service_role continua uma fronteira administrativa de confiança, nunca um papel de usuário.

revision cresce no banco em fichas/criações/instâncias/segredos. Ainda não existe rejeição obrigatória de edição concorrente: a UI atual faz updates sem comparar revisão. A Etapa 03 deverá usar UPDATE condicionado por revision e tratar zero linhas como conflito, ou introduzir RPC com compare-and-swap para múltiplas entidades. Não anunciar autosave seguro, log completo ou desfazer nesta entrega.

## 8. Migração, reconciliação e recuperação

Arquivo preparado: `20261105120000_character_creation_foundation.sql` = **Etapa SQL 004**, produto Etapa 02. Timestamp de 14 dígitos para novas migrations. Os arquivos 001/002/003 não foram renomeados nem editados. A CLI atual os reconhece como versões curtas; preservar essa correspondência no inventário, sem inventar que já constam no remoto.

Procedimento futuro, somente após revisão/autorização de implantação:

1. Suspender novas gravações numa janela curta, confirmar projeto, exportar backup consistente do banco e inventário/backup separado de objetos Storage. Testar restauração em projeto isolado. Backup do PostgreSQL sozinho não inclui bytes de Storage.
2. Executar novamente somente consultas de catálogo/histórico e comparar com baseline local, incluindo RLS, ACLs, FKs, triggers e funções. Conferir setup de Auth e ausência de bucket mesa-images. Não usar db pull de forma automática, pois alguns fluxos também propõem alterar histórico.
3. Reconciliar histórico em operação separada, aprovada: registrar como aplicadas somente versões 001/002/003 cuja equivalência foi comprovada, usando o procedimento oficial de migration repair. **Não executar aqui; não reaplicar SQL antigo.** Histórico não valida esquema por si só. Se CLI futura rejeitar versões curtas, parar e planejar baseline/timestamps em clone, sem renomear às cegas os arquivos já aplicados.
4. Em projeto de teste Supabase completo, aplicar a nova migration uma vez e executar matriz de RLS/Storage/Auth com identidades de teste. PGlite não substitui essa etapa. Revisar a proposta SQL e backup/recuperação antes de produção.
5. Depois da reconciliação, revisar plano/dry-run da CLI: somente `20261105120000` pode estar pendente. Se aparecer 001/002/003, interromper. Alternativamente aplicação manual única do SQL novo exige registro controlado dessa versão no histórico depois, na mesma janela operacional; não alternar processos sem documentação.
6. Aplicar a transação nova por operador autorizado. A migração não é idempotente; erro deve provocar rollback. Não tentar contornar erros comentando constraints/policies. Verificar histórico, novos grants/RLS, bucket privado e contagens/UUIDs/digests de dados antigos antes de liberar escrita. Só depois publicar futura UI que use os novos contratos.

Pré-requisitos: esquema real equivalente à baseline 001→002→003, schema Storage inicializado, tabelas storage.buckets/objects com RLS do serviço e execução por papel de migração autorizado. Nenhum ALTER AUTH ou deploy de função de login é necessário.

Recuperação: falha durante a transação deixa esquema anterior; não há limpeza destrutiva automática. Após aplicação bem-sucedida, manter estruturas aditivas e voltar à UI anterior é a primeira opção, pois o frontend antigo continua compatível. Não executar DROP CASCADE em tabelas com novos dados. Para reverter funcionalmente: suspender escritas, exportar novos conteúdos/mídias e mapear referências; preparar migration compensatória específica ou restaurar backup em projeto separado, comparar e recuperar dados seletivamente. Restauração total de produção pode perder alterações posteriores; exige decisão operacional explícita. Objetos Storage precisam de recuperação própria.

## 9. Verificação e pendências

Resultado final: `npm test` passou com 33 testes (20 anteriores e 13 contados na nova suíte); `npm run build` passou, com o aviso preexistente de chunk JS de 543,13 kB; `git diff --check` passou. Não existe script de lint. Contratos SQL/JS e exemplos documentados foram conferidos automaticamente. Diff dos caminhos de UI/Auth/Edge/migrations 001–003/package.json/lockfile está vazio; nenhuma dependência foi adicionada. A nova biblioteca de contratos ainda não é importada pela UI e não aumenta o bundle atual.

Arquivos novos: src/domain/contracts.js; scripts/sync-contracts.mjs; supabase/audit_foundation.sql; supabase/migrations/20261105120000_character_creation_foundation.sql; tests/foundation.test.mjs; docs/FUNDACAO_ETAPA_02.md; docs/contratos-etapa-02.exemplos.json. Arquivos atualizados: README.md, docs/AUTH_PRIVADA.md e docs/DECISOES.md. Não houve commit, push ou deploy.

Testes em tests/foundation.test.mjs cobrem cenários A–N, grants, snapshots de compartilhamento, cópia de inventário no convite, isolamento após edição, contratos SQL/JS, e comparação de registros anteriores. Auth/Storage são schemas mínimos locais, com papéis distintos e uma policy Storage intencionalmente permissiva para testar os guards. SQL de produção é executado sem remover RLS ou trocar suas policies por mocks.

Limites: PGlite não executa PostgREST, GoTrue, upload real, validação MIME pelo serviço, signed URLs, quotas, Auth Hook remoto, APIs S3/resumable, CDN nem concorrência de múltiplas conexões. A auditoria remota foi somente leitura de catálogo. Não foram feitos logins/CRUD/migrations/uploads remotos. Não há validação oficial dos livros. Testes locais usam dados fictícios identificados em código.

Não implementados: UI de ficha completa/Criações/imagens; engine de efeitos/dados; catálogo oficial; logs/desfazer; cotas agregadas; seleção persistida de retrato entre variantes; cópia de bytes entre escopos; limpeza de órfãos; novas formas de delegação; sincronização em tempo real; tabletop. Riscos anteriores de convites por posse, limitação de tentativas, recuperação e retenção permanecem fora desta etapa.

Próxima etapa: revisar/implantar a fundação em ambiente Supabase isolado e aceitar a matriz de autorização/Storage; depois construir a UI de ficha em fatias, começando por identidade, atributos e recursos manuais com revision/conflitos e conversão de legado revisada. Desenvolver inventário e imagens depois de fechar seus ciclos de upload/seleção/remoção. Motores de regras e tabletop continuam posteriores.

## Referências técnicas consultadas

- [Migrations e histórico no Supabase](https://supabase.com/docs/guides/local-development/database-migrations).
- [Criação e limites de buckets](https://supabase.com/docs/guides/storage/buckets/creating-buckets).
- [Limites de upload](https://supabase.com/docs/guides/storage/uploads/file-limits).
- [Schema de Storage e uso da API para operações de objetos](https://supabase.com/docs/guides/storage/schema/design).

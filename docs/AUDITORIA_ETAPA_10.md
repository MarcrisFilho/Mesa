# Auditoria e estabilização — Etapa 10/11

## A. Resumo executivo e método

Auditoria estática de React, domínio, quatro Edge Functions, nove migrações locais (incluindo a nova migração 10), contratos de dados, testes e documentação. Foram executados testes Node/PGlite, build Vite e inicialização local. Não houve acesso ao projeto Supabase remoto, migração remota, deploy, criação de conta ou upload. O estado remoto das migrações posteriores à fundação continua desconhecido; relatos anteriores do proprietário não substituem conferência atual. Um caminho de perda de valor persistido (E10-01, P0) foi corrigido localmente; a proteção remota depende da aplicação manual da migração 10. Há outras correções P1 e bloqueadores de integração antes do tabletop.

O Documento Mestre em PDF pôde ser extraído localmente (22 páginas, cerca de 41 mil caracteres), embora alguns acentos tenham saído corrompidos. Foram conferidos seus princípios de ficha como fonte de verdade, cópia independente de campanha, mestre no escopo de sua campanha, segredo no servidor e regras versionadas. Esta extração não equivale a uma matriz completa de conformidade de cada requisito; o PDF não foi alterado.

## Inventário da implementação local

| Área | Interface, lógica e persistência no código | Autorização e testes locais | Dependência ou lacuna |
| --- | --- | --- | --- |
| Login privado, troca de senha, sessão, papéis | Telas, contexto Auth, `private-auth`, `managed_accounts` e hook SQL | Testes de handler e PGlite; checagem de conta ativa no backend | Dashboard Auth e função remota ainda exigem conferência real |
| Biblioteca, criação guiada e ficha | Editor compartilhado; atributos, origem, classe, perícias, retrato, recursos, condições e progressão; original em `characters` | Revisão otimista, propriedade via RLS; testes de domínio/PGlite | Regras comunitárias e lacunas oficiais declaradas na documentação |
| Criações, inventário, efeitos | Criações e instâncias JSONB, ofertas, imagens privadas, motor local e editor | RLS, contratos e testes locais | Efeitos condicionais/temporários dependem de contexto e comando explícito; Storage real pendente |
| Dados, histórico e recursos | Motor de dados, `dice-roll`, `game-action`, RPCs atômicas e histórico | Testes de handler/PGlite, idempotência por comando | Máximo afetado por instâncias concorrentes não é serializado com o comando |
| Campanhas, convites, Central do Mestre | Membros, fichas copiadas, NPCs, criaturas, sessões, pistas, encontros, iniciativa e eventos | RLS/RPCs e teste local de isolamento; Realtime refaz SELECT autorizado | Migração 09, publicação Realtime e fluxo multicliente reais pendentes |
| Sincronização | Assinaturas de algumas tabelas e refresh no foco da aba | Inspeção estática; prevenção local de recarga de rascunhos | Sem teste hospedado de entrega, reconexão ou ordem de eventos |
| Tabletop | Sem implementação nesta etapa | Contratos existentes examinados | Cenas, mapas, tokens, alvos, dano/resistência e transições são Etapa 11 |

As áreas acima têm testes em níveis diferentes. Um teste de handler com cliente simulado ou uma migração aplicada em PGlite **não** comprova integração com Auth, Storage, Realtime ou políticas adicionais de um projeto Supabase hospedado.

## B. Problemas identificados, priorizados

| ID | Prioridade | Módulo e evidência | Impacto e tratamento |
| --- | --- | --- | --- |
| E10-01 | P0 | `record_resource_action` da migração 07 aplicava `least(max,current+delta)` também em reduções. Ex.: 40 PV, máximo 30, redução 5 retornava 30. | Perda indevida de 5 PV. Corrigido na migração 10 e testado em PGlite, incluindo repetição de comando e original intacto. |
| E10-02 | P1 | `InvitePage` inseria personagem com nome/conceito sem `sheet_data`; o banco usava `{}` como padrão e o convite copiava `{}`. | Campanha podia receber uma ficha sem atributos/recursos. Corrigido reutilizando o criador guiado e a mesma persistência da biblioteca. Teste do contrato de gravação e build; clique real pendente. |
| E10-03 | P1 | Campo “atual” de recurso enviava `game-action` em cada `onChange`; digitar vários algarismos podia produzir várias ações. | Histórico e valor intermediário incorretos. Agora há confirmação explícita, validação de delta inteiro e bloqueio durante operação. Build; interação real pendente. |
| E10-04 | P1 | Atualização Realtime da ficha considerava apenas o rascunho principal; itens do `ContentPanel` tinham estado não salvo independente. | Recarga podia desmontar e perder edição de item. O marcador `data-unsaved-content` agora impede a recarga automática e mostra conflito. Revisão estática e build; teste de navegador multicliente pendente. |
| E10-05 | P2 | Refreshes sobrepostos em `CampaignPage` e `AuthContext` podiam aplicar uma resposta antiga após a mais recente. | Estado visual obsoleto, inclusive papel exibido. Contadores de geração ignoram respostas antigas. Build; teste real de rede lenta pendente. |
| E10-06 | P2 | Cliques rápidos de recurso eram enfileirados e podiam gerar ações repetidas; a Central não tinha bloqueio síncrono antes do primeiro render com `busy`. | Ações duplicadas por cliques próximos. Travas síncronas impedem novas operações até confirmação da anterior. Cliques deliberados sequenciais continuam possíveis. |
| E10-07 | P2 | Falha ao criar convite limpava `recipient`, deixando o próximo envio potencialmente geral. | Risco de convite com destinatário errado. Campo só é limpo após confirmação. |
| E10-08 | P1 mitigado localmente | `game-action` calcula o máximo após ler `content_instances`. A migração 10 adiciona trigger que incrementa a revisão da ficha quando uma instância muda; a RPC bloqueia a ficha e recusa revisão antiga. | O teste PostgreSQL local cobre inserção de item e rejeição de cálculo com revisão antiga. Concorrência simultânea e comportamento no Supabase hospedado ainda precisam de homologação. |
| E10-09 | P1 operacional | Histórico remoto 05–09, funções, hook, Storage e publicação Realtime não foram consultados nesta auditoria. | Não é possível declarar pronto para produção. Conferência manual e homologação real são bloqueadores. |
| E10-10 | P2 | Build produz JS de cerca de 710 kB minificado, acima do aviso Vite de 500 kB. A Central refaz várias consultas e lê até 100 eventos/ações/rolagens por refresh. | Custo de carregamento e rede em campanhas grandes. Medir em ambiente real antes de modularizar/paginar; nenhuma alteração ampla de arquitetura sem medida. |
| E10-11 | P2 | Sem script de lint ou testes de componente/navegador e sem sessão Supabase de teste nesta etapa. | Foco, responsividade, reconexão e Storage não têm aceite visual/ponta a ponta. Pendência explícita. |
| E10-12 | P2 operacional | A migração 003 removeu o trigger que barrava criação pública; o texto histórico em `AUTH_PRIVADA.md` ainda o descrevia no presente. | Signup deve continuar desabilitado no Dashboard Auth. Documentação corrigida; estado remoto não verificado. |

Não foram confirmadas chaves secretas embutidas no frontend. `.env.example` contém placeholders públicos. A revisão não encontrou acesso narrativo irrestrito automático do admin: os helpers de mestre exigem campanha própria. Não há evidência local suficiente para afirmar ausência absoluta de falhas de autorização no serviço remoto.

## C. Correções executadas e arquivos

- `supabase/migrations/20261110120000_resource_integrity.sql`: substitui a função de recurso, concede leitura mínima de campanhas/membros ao `service_role` e adiciona trigger de revisão para mudanças de instâncias. Reduções acima do máximo ocorrem gradualmente; recuperações continuam limitadas. **Revisar e aplicar manualmente após a 09** no projeto correto. Se 07 ainda não foi aplicada, manter a ordem 07, 08, 09, 10. Não editar retroativamente a 07. A migração não repara ações antigas; se a 07 foi usada remotamente, revisar `game_actions` para identificar eventuais truncamentos e decidir correção de dados caso a caso.
- `tests/master-center-db.test.mjs`: aplica a sequência local até 10 e cobre 40 → 35 → 30, recuperação limitada, repetição, original independente e EXECUTE negado ao usuário comum.
- `src/components/character/ResourceTracker.jsx` e `CharacterSheet.jsx`: confirmação de valor exato, validação, trava de ação, estado de operação no editor e proteção dos rascunhos de conteúdo contra recarga. Ações rápidas agora esperam a anterior terminar.
- `src/pages/InvitePage.jsx`, `Dashboard.jsx`, `src/lib/character-repository.js`: fluxo de convite reutiliza o criador e a persistência completa existente; a verificação por `request_id` evita reinserir automaticamente após resposta perdida.
- `tests/character-refinement.test.mjs`: regressão do contrato de inserção completa e de conferência sem nova inserção.
- `src/pages/CampaignPage.jsx` e `src/context/AuthContext.jsx`: geração de refresh, trava síncrona de operação e preservação do destinatário do convite após falha.
- `README.md`, `docs/ACOES_ETAPA_07.md`, `docs/AUTH_PRIVADA.md`: estado atual de Realtime, mudança incremental dos recursos e requisito operacional de signup.

## D. Segurança

- **RLS e dados:** tabelas pessoais usam propriedade; fichas de campanha usam cópia com `source_character_id`; mestre atua somente na campanha própria. Testes PGlite cobrem alguns usuários e duas campanhas. RLS no projeto hospedado e políticas adicionais preexistentes precisam de revisão em catálogo real.
- **Auth:** frontend consulta `managed_accounts`, Edge valida JWT/conta e SQL exige conta pronta. Papéis não são derivados da rota. `private-auth` usa limite de tentativas e CORS declarado; confirmar hook, signup desativado, limites nativos do Auth e revogação no serviço real.
- **RPCs e histórico:** ações de recurso, progressão e rolagens são registradas por RPC de `service_role`, com revisão e `command_id`; o cliente não envia resultado ou máximo confiável. RPCs da Central verificam mestre, vínculo e revisão conforme testes locais. A invalidação por instância de E10-08 passou no teste local; concorrência simultânea remota permanece sem homologação.
- **Segredos, Storage e Realtime:** notas privadas e eventos possuem políticas separadas; bucket `mesa-images` é privado na migração 04 e URLs assinadas são curtas. Realtime refaz SELECT protegido. Testar com contas reais distintas, políticas efetivas de `storage.objects`, URLs expiradas e vazamento por assinatura antes de produção.
- **Frontend:** chave publicável/anon é esperada; chave `service_role`/secret fica apenas em scripts locais e Edge. Não colocar credenciais em `VITE_`, logs, Git ou resposta de API. A interface React renderiza texto como texto; nenhuma avaliação de HTML arbitrário foi identificada no fluxo auditado.

## E. Banco e implantação controlada

Ordem local: `001_initial.sql`, `002_private_auth.sql`, `003_fix_admin_creation.sql`, `20261105120000_character_creation_foundation.sql` (04), `20261106120000_dice_roll_history.sql` (06), `20261107120000_game_resource_actions.sql` (07), `20261108120000_character_progression.sql` (08), `20261109120000_master_center.sql` (09), `20261110120000_resource_integrity.sql` (10). A numeração 05 corresponde ao motor local de efeitos e não a uma migração SQL específica.

O proprietário informou anteriormente que 001–004 foram aplicadas. Essa informação e a publicação das contas não foram reconferidas nesta auditoria. **Antes de qualquer aplicação**, comparar `supabase_migrations.schema_migrations`, funções, políticas, colunas e bucket do projeto correto com estes arquivos e verificar dados existentes. Aplicar somente arquivos realmente pendentes, na ordem, com plano de backup e janela de reversão definidos pelo proprietário. A migração 10 é transacional e não altera dados existentes imediatamente; passa a reger ações futuras. Não executar `db reset`, `db push` ou SQL remoto automaticamente.

Para usar as funções, conferir `supabase/config.toml`, secrets Edge `ALLOWED_ORIGINS` e `LOGIN_RATE_SECRET`, hook de token, quatro funções (`private-auth`, `dice-roll`, `game-action`, `character-progression`), bucket privado/policies, `supabase_realtime`, URL/chave publicável em `.env.local` e no build Vercel. `vercel.json` contém fallback SPA. Seguir os guias de cada etapa e testar primeiro em projeto controlado. Nenhuma credencial real foi exigida ou lida aqui.

## F. Qualidade do código e desempenho

Foi eliminada a duplicação da gravação de personagem entre biblioteca e convite. A revisão de estados assíncronos recebeu guards pequenos, sem troca de stack nem reescrita de páginas. `CampaignPage.jsx` ainda concentra consulta, estado e UI em um arquivo grande; sua divisão deve ser feita quando houver testes de componente e ganho mensurável. O build tem aviso de tamanho de bundle. A Central usa refresh completo por evento e histórico com limite 100, sem paginação; medir carga e tamanho de campanhas antes do tabletop. Não foi adicionado lint porque não existe script configurado; definir regras e corrigir baseline em etapa própria evita um diff amplo sem relação com bugs.

## G. Validação e limites

`npm test`: 111 aprovados, 0 reprovados após as correções. Inclui testes de domínio, handlers e banco em PGlite; dois casos de regressão foram acrescentados (um caso SQL no teste da Central e um caso de persistência de criação). `npm run build`: aprovado, com aviso de bundle. `npm audit`: 0 vulnerabilidades reportadas no momento da auditoria. `git diff --check`: sem erros. `npm run dev` iniciou em cerca de 505 ms e a página local respondeu HTTP 200 com a raiz React. Essa resposta HTTP não demonstra a tela autenticada nem operações Supabase. Não há script `lint`.

Não houve cobertura percentual mensurada. Não se testaram em navegador autenticado: criação por convite, dois mestres/jogadores, bloqueio de conta com JWT antigo, upload/URL assinada, entrega Realtime, responsividade desktop/tablet/celular, teclado, leitores de tela, latência e falha de rede real. Validação por leitura de código ou build não deve ser apresentada como fluxo funcionando em produção.

## H. Prontidão para tabletop

Reutilizáveis: IDs de campanha, ficha pessoal/cópia, NPC/criatura, encontros/participantes, iniciativa, recursos, efeitos, rolagem/histórico, imagens privadas e RLS por campanha. A ficha permanece fonte de verdade e a cópia da campanha é independente.

Bloqueadores técnicos antes de automatizar ataques e movimentação: contrato servidor para cena/token/alvo; resolução verificada de acerto, dano e resistência; aplicação idempotente do dano na ficha do defensor; versão transacional de efeitos/instâncias que alteram máximo; autorização e assinatura Realtime testadas com contas diferentes; recuperação após desconexão. Nada disso foi implementado nesta etapa. O tabletop deve avançar por contratos e testes de integração, sem presumir regras oficiais não verificadas.

## I. Pendências

**Bloqueadores:** conciliar histórico remoto, aplicar migrações pendentes com revisão manual, conferir quatro funções/hook/Storage/Realtime e testar isolamento/fluxos reais; homologar E10-08 sob concorrência antes de dano automático.

**Importantes:** homologar convite com criação guiada, recursos sob concorrência e falha de rede, rascunhos em duas abas, sessão/bloqueio, upload privado e dispositivos reais; medir performance da Central.

**Melhorias futuras:** paginação do histórico, divisão progressiva da Central, script de lint, testes de componente e monitoramento de performance.

**Reformulação visual pendente:** ficha e Criações continuam com o desenho atual; não foram redesenhadas nesta auditoria.

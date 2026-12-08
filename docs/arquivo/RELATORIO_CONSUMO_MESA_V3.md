# MESA — Auditoria de consumo de recursos por ação

02/12/2026, horário de Brasília. Código de referência `e7de81a`, com a política MESA LOW EGRESS registrada em `67fafd9`. O escopo é o projeto React/Vite, Supabase e Vercel. Fase C desativada no ambiente publicado.

## 1. Resumo executivo

O inventário tem **279 ações ou superfícies em 12 módulos**. A matriz tem **422 linhas**. Foram instrumentadas **67 ações distintas**, com **138 cenários no adaptador do cliente/Edge** e **45 cenários SQL locais**, além da evidência histórica de mídia. A medição por ação completa de produção permanece indisponível.

Os desperdícios de maior confiança são o autosave que grava após retornar ao valor original, a remontagem de 18 linhas de composição quando só o título do combate muda e a projeção ampla de conta executada por polling. Na homologação autenticada do Preview, cada conta transferiu cerca de 626 KB no único GET integral do Bar Bode Rouco. O inventário V2 registra 3,71 MB de tamanho para o PNG de Cemitério. Entre os corpos novos sem mídia, o catálogo integral de 106 itens foi o maior na bancada SQL, com 70.859 B antes de envelope HTTP e compressão.

O projeto já evita N+1 para hidratar fichas vinculadas, compartilha o canal de histórico e confirma variações de recurso sem releitura normal de ficha. Preserve esses contratos antes de mexer nos contadores.

## 2. Metodologia

- **Adaptador local.** O SDK Supabase e os módulos reais de cache, repositório, rolagem, recursos, Auth e movimentos chamam um `fetch` sintético fechado por origem. Um identificador de ação, papel e cenário associa as chamadas via `AsyncLocalStorage`. Edge interna tem seu próprio salto e deixa REST, RPC e Auth separados. O exportador guarda metadados da medição, nunca URL, parâmetros, headers, senhas, JWTs, payloads privados ou conteúdo dos corpos.
- **Banco local.** PGlite carrega as migrations no banco efêmero e inicializa seis contas, uma campanha, um vínculo vivo por jogador, duas cenas e um combate com 16 participantes. Cada ação SQL recebe snapshots próprios de `pg_stat_xact_user_tables` na transação. São observados o comando despachado, scans, tuplas, linhas modificadas e JSON das linhas devolvidas. Um scan pode estar em uma função, trigger ou condição RLS. O número de scans não conta comandos SELECT.
- **Eventos.** A fixture chama os callbacks reais de cena e histórico. Mede inscrições, encerramentos, recepções, recuperação e bytes do evento JSON injetado. Nos cenários de seis consumidores, são seis clientes de teste isolados no mesmo processo. Não há frames reais, cabeçalhos de protocolo, servidor Phoenix ou medição de entrega pela publicação de WAL.
- **Evidência histórica.** O [V2](RELATORIO_EGRESS_MESA_V2.md) registra mídia e o Preview manual. Reutilizei também os ensaios locais de navegação, recursos e rolagens. O replay atual usa apenas fixtures sintéticas.

Os casos de cache incluem primeira leitura, repetição, expiração por timestamp, duas montagens concorrentes, limpeza de chave simulando F5, abortamento, retry e reconexão simulada do histórico. Mestre e jogador foram exercitados onde havia fixture. A janela em repouso é um modelo do código. Largura de janela, aparelho móvel real, rede instável real, perfis em segundo plano e tentativas após retorno de foco no app completo seguem como verificação pendente.

```powershell
node scripts/bench-action-costs.mjs --check
node scripts/bench-action-costs.mjs --record
node scripts/bench-navigation-cache.mjs
node scripts/bench-resource-path.mjs
node scripts/bench-dice-latency.mjs
```

`--check` compara o contrato determinístico do adaptador e falha em mudança dos contadores e tamanhos da fixture. `--record` reexecuta SQL e regenera a matriz e a linha de base JSON. Compare a mudança antes de atualizar a referência. As durações ficam no registro observado, fora da igualdade de regressão.

## 3. Arquitetura atual

React Router e Vite carregam telas e serviços privados sob demanda. TanStack Query centraliza cache por identidade, escopo e recurso. O cliente lê/escreve via PostgREST, RPC e Storage. Funções Edge validam e comandam operações críticas. PostgreSQL contém RLS, revisão, autorização de escopo, projeções para UI e eventos. O SDK Supabase compartilha uma conexão Realtime por cliente quando há canais, com inscrições por propósito. As Fases A+B protegem o caminho de imagens e reaproveitam binários em memória. A implementação de IndexedDB permanece reservada à flag da Fase C.

## 4. Inventário de funcionalidades

| Módulo | Itens inventariados | Superfícies |
| --- | ---: | --- |
| Autenticação e navegação | 21 | Rotas, login/senha/refresh, dashboard, menu, foco, online, repouso |
| Biblioteca de personagens | 18 | Busca, criação, abertura e vínculo de fichas, galeria, reconciliação |
| Ficha de personagem | 27 | Campos, revisões, autosave, recursos, condições, tokens e evolução |
| Inventário e equipamentos | 23 | Itens, catálogos, equipamento, munição, customização e ataque |
| Rituais e habilidades | 16 | Catálogos, filtros, detalhes, aquisição, rolagens e NEX |
| Campanhas | 26 | CRUD, sessões, participantes, convites, histórico e retomada de exclusão |
| NPCs e criaturas | 19 | NPC narrativo/completo, cópias, instâncias, mídia, status e identidade |
| Tabletop | 43 | Cenas preparadas/ativas, mapas, tokens, gestos, janela de ficha, recursos |
| Combate | 35 | Planner, equipes, cards, iniciativas, visibilidade, dano/cura e encerramento |
| Rolagens | 16 | Rolagem local/Edge, histórico compartilhado, filtro e reconciliação |
| Pistas, Criações e imagens | 21 | Leitura, revelação, instâncias, efeitos, compartilhamento e upload |
| Administração | 14 | CLI, inventário, diagnóstico e manutenção |

Os arquivos responsáveis, papéis, cenário, classificação e medidas disponíveis estão na [matriz de ações](../performance/ACTION_NETWORK_COSTS.csv). Ela inclui fluxos pedidos sem superfície confirmada, como duplicação autônoma de personagem e botões de passar turno ou avançar rodada. Essas entradas são marcadas como indisponíveis. A matriz distingue controle local inventariado de fluxo medido, e mostra os campos não observados em branco.

## 5. Consumo por módulo

Biblioteca, ficha, catálogo, elenco e inventário têm caminhos quentes com zero leituras no adaptador. A Central/mapeamento de campanha faz chamadas adicionais fora do helper. Ações de recurso e rolagem concentram validações internas no servidor. No Tabletop, o gesto é local, a soltura chama uma RPC e as reconciliações de cena e imagem têm custos próprios. O Planner é o caso de maior amplificação de escrita observado. Criações separam reserva, upload e miniatura. Administração tem custo conhecido apenas para as janelas de manutenção documentadas no V2.

## 6. Consumo por ação

Corpos de resposta no cliente sintético. B = bytes. O CSV mostra métodos, erros, retries, cancelamentos, emitters simulados, tamanhos e latência por cenário.

| Ação/cenário | Chamadas do cliente | Corpo recebido | Trabalho adicional observado |
| --- | ---: | ---: | --- |
| Login, com OPTIONS emitido à parte | 1 POST Edge + 1 OPTIONS | 72 B + 0 B | 1 REST, 3 RPC e 1 Auth internos no POST |
| Validar conta | 1 GET REST | 161 B | Projeção ampla |
| Refresh SDK / restauração de sessão quente | 1 POST Auth / 0 | 241 B / 0 B | Refresh depende da validade da sessão real |
| Logout SDK / troca de senha | 1 POST Auth / 1 POST Edge | 0 B / 11 B | Troca tem 2 RPC, 1 REST, GET e PUT Auth internos |
| Biblioteca do jogador fria / quente | 2 GET / 0 | 328 B / 0 B | Ficha e catálogo de campanhas vinculadas |
| Biblioteca do mestre fria / quente | 1 GET / 0 | 155 B / 0 B | Lista de campanhas, isolada de pendências e mídia |
| Elenco frio, 6 vínculos / quente | 2 GET / 0 | 7.094 B / 0 B | Vínculos e originais em lote |
| Ficha fria / quente / duas montagens concorrentes | 1 GET / 0 / 1 GET | 658 B / 0 B / 658 B | No F5 simulado, 1 GET volta a ser necessário |
| Ficha com erro seguido de retry | 2 GET | 705 B | 1 resposta 400 injetada, 1 retry. Não indica que um 400 real deva ser repetido |
| Autosave depois de voltar ao valor inicial | 1 PATCH | 660 B | Corpo enviado de 534 B. SQL equivalente alterou 2 linhas totais |
| Alterar PV pessoal | 1 POST Edge | 103 B | 3 REST, 1 RPC e 1 Auth internos. Sem refetch de ficha no caminho confirmado |
| Rolar perícia pessoal | 1 POST Edge | 795 B | 2 RPC e 1 Auth internos |
| Arrastar sem soltar / concluir movimento | 0 / 1 POST RPC | 0 B / corpo do token | SQL da soltura alterou 1 token e inseriu 1 evento |
| Evento de cena isolado do jogador | 1 GET + 1 recepção simulada | 145 B | Payload JSON injetado de 225 B. Revalida a linha autorizada |
| Histórico aberto em duas superfícies | 1 GET na primeira e 0 na segunda | 2 B (lista vazia) | 1 inscrição partilhada. Evento íntegro aplica patch sem leitura |
| Mapa frio e quente, 1.024 B sintéticos | 3 / 1 | 1.167 B / 76 B | Frio: metadado, assinatura e corpo. Quente: metadado e zero corpo de mídia |
| Envio sintético de imagem de Criação com miniatura | 3 | 344 B | Reserva REST, upload Storage e PATCH da miniatura. 437 B de entrada do adaptador, incluindo multipart |

Em cada papel, uma tentativa abortada chegou ao adaptador e retornou sem resposta HTTP. A bancada nova não usou revalidação HTTP com 304. O benchmark de mídia anterior contém esse caso, separado dos números acima. Contagens de endpoint repetido incluem chamadas legítimas como as duas verificações de rate limit por login. Leituras GET equivalentes são sinalizadas à parte por comparação em memória, sem exportar URLs. O contador inclui retries justificados.

## 7. Consultas SQL e amplificação de escrita

| Ação da fixture PGlite | Scans | Inseridas/atualizadas/excluídas | JSON de retorno SQL |
| --- | ---: | ---: | ---: |
| Catálogo integral, 106 linhas | 107 | 0 / 0 / 0 | 70.859 B |
| A mesma lista só com id/nome | 107 | 0 / 0 / 0 | 5.122 B |
| Conta, projeção ampla / com cinco campos incluindo nome de exibição | 1 / 1 | 0 / 0 / 0 | 197 / 136 B |
| Salvar ficha com mesmo estado | 9 | 0 / 2 / 0 | 4.137 B |
| Movimento, 1º comando / reenvio idempotente | 24 / 13 | 1 / 1 / 0; 0 / 0 / 0 | 444 / 444 B |
| Ativar cena | 13 | 0 / 3 / 0 | 397 B |
| PV, PE ou SAN de ficha com vínculo vivo | 17 cada | 1 / 2 / 0 cada | 511–518 B |
| Criar encontro de 16 participantes | 168 | 19 / 0 / 0 | 62 B |
| Mudar apenas o título desse encontro | 221 | 18 / 1 / 18 | 62 B |
| Contexto interno de início de combate | 64 | 1 / 0 / 0 | 44.877 B |
| Confirmar início com 11 iniciativas automáticas | 324 | 23 / 12 / 1 | 89 B |
| Ler encontro iniciado, mestre / jogador | 54 / 77 | 0 / 0 / 0 | 13.168 / 5.203 B |
| Revelar ou ocultar status quando muda | 24 cada | 0 / 3 / 0 cada | 408–409 B |
| Registrar 5 iniciativas / publicar ordem de 16 | 38 / 108 | 0 / 6 / 0; 0 / 18 / 0 | 13 B cada |
| Encerrar encontro | 7 | 0 / 2 / 0 | 16 B |

A resposta SQL é JSON das linhas observadas, inclusive o envelope local de colunas. O retorno do navegador difere em formatação, autorização, filtros e compressão. Na escrita de ficha, o UPDATE se propaga à projeção `tabletop_team_status` pelo trigger de sincronia da ficha. Uma variação registrada também insere `game_actions`. Visibilidade de combate atualiza participante, card do mestre e card do jogador quando efetivamente muda. O início grava estado e cartões e consome a reserva; priorize a evidência de seletividade antes de otimizar essas escritas necessárias.

O recorte de investigação cobre consultas e escritas reais em PostgreSQL local. A RPC de participantes devolveu 5 linhas e 576 B de JSON para cada papel. Planejar sessão com nota fez 3 inserções, e iniciar ou concluir fez 1 atualização e 1 inserção de evento. Revelar pista direcionada fez 2 inserções e 1 atualização. Repetir o mesmo comando modificou 0 linhas. Só o jogador destinatário leu a pista. NPC narrativo sem dependências usou uma mutação por etapa de CRUD testada. A rolagem manual escreveu 1 linha, e o reenvio com o mesmo comando escreveu 0.

O plano local para leitura de ficha por ID usa **Index Scan em `characters_pkey`**, com uma linha estimada. O JSON inclui nomes de triggers e funções e contagem dos índices das tabelas críticas. A extensão `pg_stat_statements` não aparece na distribuição local usada. Query Performance, `pg_stat_activity`, estatísticas de índices e tabelas em produção, tempos internos por função, I/O persistente, planos representativos e redundância de índices permanecem indisponíveis. Evitei extrair conclusões de índices ausentes e sequential scans locais com tabelas pequenas. [Estatísticas Supabase](https://supabase.com/docs/guides/database/extensions/pg_stat_statements) · [Inspect](https://supabase.com/docs/guides/observability/inspect) · [Planos PostgREST](https://supabase.com/docs/guides/api/query-plans)

## 8. REST, RPC e consultas redundantes

A busca estática encontrou 33 linhas com consultas de projeção ampla nos pontos inspecionados do frontend. Parte corresponde a editores que precisam de documentos completos. Casos prioritários são conta (alta frequência), catálogos com dados de detalhes antecipados e retorno integral do save.

`campaignEntitiesQuery` deduplica chaves e agrupa originais em `in('id', ids)`. O caminho quente mede 0 leituras. Uma consulta leve existente atende o resumo da Central. Avalie o uso de ficha integral por consumidor antes de cortar a segunda leitura do elenco. A rota completa de campanha exige campanha atual e também lê participantes e resumos. Alguns gatilhos usam `fresh:true` de propósito. Não declare duplicata entre esses fluxos sem medir o mesmo escopo e revisão.

O cache usa validades por domínio, um retry e refetch de foco desabilitado no padrão TanStack do MESA. Páginas implementam reconciliações explícitas com regras próprias. Nas abas de Central, várias consultas já são condicionais. São candidatos o encontro entre reentrada e reconexão, a sessão e a montagem de componentes. N+1 no restante das galerias, refetch de abas fechadas e invalidações globais ainda exigem traço com o fluxo completo. [Padrões TanStack](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)

## 9. Realtime

| Canal e consumidor | Escopo e tabelas | Ciclo e custo indireto |
| --- | --- | --- |
| Biblioteca, `Dashboard` | Dono, personagens ou campanhas conforme perfil | Monta por modo/usuário. Atualiza cards ou invalida. Cleanup na troca/saída |
| Central, `CampaignPage` | Campanha, `campaign_events`, `tabletop_team_status` e `campaign_encounters` para mestre | Monta com campanha pronta. Reconciliadores por parte e caches seletivos |
| Equipe, `TabletopPage` | Campanha, `tabletop_team_status` | Monta na mesa. Atualiza status no cache ou coalesce releitura e resolve retrato alterado |
| Cenas, `subscribeSceneChanges` | Campanha, `campaigns`, `tabletop_scenes`, vínculos e originais quando habilitados | Um aviso isolado do jogador virou 1 GET. Mestre e recuperação podem consultar mais partes. Cleanup no desmontar |
| Tokens, `TabletopPage` | `tabletop_tokens` por cena | Remonta ao trocar cena. Eventos íntegros aplicam patch, inconsistências reconciliam snapshot |
| Encontro, `useTabletopEncounter` | Campanha, estado, cards autorizados e encontros para mestre | Cards locais ou leitura agrupada para jogador. Sinais/recuperação podem reler o encontro |
| Ficha, `CharacterSheet` | ID da ficha em `characters` ou `campaign_characters` | Guarda de revisão. Atualização incompleta ou falha pode consultar a ficha |
| Rolagens, `roll-history` | Campanha, `dice_rolls`; histórico pessoal usa REST | Consumidores por cliente/escopo reutilizam 1 canal. Último remove. Reinscrição ou evento incompleto pode ler histórico |
| Notificações, `ResourceNotifications` | Inserções de `game_actions`, visibilidade protegida pela RLS | Serviço privado. Eventos produzem notificações e falhas acionam reconciliação. Foco/online têm política própria |

Em seis consumidores sintéticos do histórico, uma rolagem pública injetada gerou **6 recepções e 2.280 B de JSON**. Cada entrega teve 380 B no exemplo. Nenhum refetch no evento íntegro. O fan-out verdadeiro depende de conexão, filtros, acesso, revisões e tópicos ativos. Não some ações SQL ao WebSocket. A soltura do token gera UPDATE e evento duráveis. O gesto temporário observado pelo módulo de cálculo de ponteiro usa zero operações. Um envio temporário pelo socket não foi observado nos gestos medidos.

As mutações em múltiplas tabelas do combate podem alimentar diversas projeções. Um UPDATE de PV ligado envolve ficha, projeção de equipe e log de ação. Isso mostra caminhos de fan-out, sem provar que todas as abas recebem todos os eventos. A análise não indica migrar para Broadcast até medir volume e escopo. [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) · [Broadcast](https://supabase.com/docs/guides/realtime/broadcast)

## 10. Storage

Metadados, verificação de versão, assinatura, transferência integral e miniatura são operações separadas. A remontagem a quente da fixture baixou zero binários, mesmo após revogar a Object URL e repetir a confirmação de versão. Os ~626 KB por perfil no Preview e 9,40 MB do benchmark Fase B permanecem a evidência aplicável à mídia em tamanho representativo. O V2 também mede 2,41 MB de imagens na Fase C quente em ambiente controlado. Esta auditoria preserva esses resultados.

O caminho de upload instrumentado é a criação com imagem preparada e miniatura. Galerias, downloads parciais, hit do CDN, chaves de cache HTTP de cada navegador, persistência em IndexedDB e falhas de upload remotas seguem sem medida nova. `304`, cache do navegador, recuperação por Object URL e cache do CDN são sinais de camadas diferentes. Preserve curto prazo de assinatura e autorização atual. [Cache HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching)

## 11. Edge Functions

| Função | Evidência e pontos de atenção |
| --- | --- |
| `private-auth` | Login e troca medidos. O rate limit em dois escopos é deliberado. Não trate as duas RPC de consumo como duplicação. |
| `game-action` | 1 invocação de recurso, 3 consultas REST internas, 1 Auth e 1 RPC de gravação. Fichas externas/campanha e equipamento seguem por ramos adicionais. |
| `dice-roll` | Manual e perícia consolidadas usam contexto e persistência, 2 RPC e 1 Auth. Início de combate usa duas RPC instrumentadas em PGlite, com preparação, revisão e reserva. |
| `character-progression` | Código carrega ficha, conta, catálogo de habilidades, rituais, eventos e inventário. Os catálogos são candidatos a análise de contexto, com impacto de rede pendente. |
| `campaign-deletion` | Entrada de status, jobs, reserva de cópia, Storage e etapas transacionais. Cobertura funcional existente, sem números novos de custo de invocação. |
| `tabletop-combat` | Endpoint legado recusado no teste existente. Trilha de combate atual observada via RPCs e `dice-roll`. |

Os registros no JSON incluem latência do adaptador por salto e bytes de entrada e de saída. Não incluem cold start, região, Gateway ou tempo remoto. A simulação anterior com 20 ms artificiais marcou 31,2 ms na confirmação de recurso sem releitura, contra 62,37 ms e 20 releituras em 20 ações no caminho histórico. Preserve a melhoria ao mudar contrato.

## 12. Autenticação

`getSession` consultou a sessão local sem rede na fixture. `refreshSession` e logout emitiram uma chamada cada. O login usa autenticação após resolução e rate limit, e AuthProvider valida a conta separadamente. O polling de conta é diferente da renovação do token. Troca de conta invalida sessão e caches. A resposta de `managed_accounts` ampla é recorrente. A projeção local contendo usuário, papel, ativo, troca de senha e nome exibido reduziu 197 para 136 B no JSON SQL da fixture.

No foco, o hook pode iniciar leitura mesmo se houver uma checagem em andamento. O contador de geração ignora resposta antiga. A execução real coincidente e sua frequência precisam de registro. Preserve o prazo de revogação e o bloqueio da conta em qualquer mudança.

## 13. Repouso

Modelo em janela semiaberta após a abertura, com aba autenticada e sem outros gatilhos, excluindo a leitura inicial. O código agenda validação a cada 60 s. O SDK instalado usa heartbeat padrão de 25 s por socket conectado. Os valores refletem janelas completadas no relógio virtual, sem medir pacotes ou atraso real.

| Janela | Validações de conta por aba / seis abas | Tentativas de heartbeat por socket / seis sockets |
| --- | ---: | ---: |
| 5 min | 5 / 30 | 12 / 72 |
| 30 min | 30 / 180 | 72 / 432 |
| 60 min virtuais | 60 / 360 | 144 / 864 |

A validação se aplica a dashboard, ficha, Tabletop e combate enquanto o provedor permanece ativo. Heartbeats se aplicam quando existe socket conectado, independentemente do número de inscrições naquela conexão. Comparação de abas ativas e em segundo plano depende do navegador e de throttling. Refresh de token depende do tempo de expiração e resposta da rede. Reconexões, mudança de foco e eventos dos demais jogadores entram em trilhas próprias. Há sondas iniciais e retries condicionais nas páginas, sem atribuí-los ao repouso. No ensaio de mídia montada do V2, avançar até quatro horas não baixou novos corpos de imagens.

## 14. Sessões simuladas de quatro horas

A programação soma vetores observados por ação em um mestre e cinco jogadores. O JSON guarda cada frequência por papel. Exemplos para investigação são 6 aberturas frias de ficha, 33 rolagens de perícia, 57 confirmações de movimento e 120 entregas sintéticas. Combate reusa o cenário SQL de 16 participantes e modela 96 alterações de PV, 105 rolagens manuais e 78 movimentos no adaptador. Intensa inclui 12 F5 simulados, 12 reconexões, 165 perícias e 130 movimentos. Quente repete leitura com cache de dados válido e 10 verificações de mapa com bytes em memória.

| Sessão | Chamadas cliente REST / RPC / Edge | Chamadas internas Edge | Corpos HTTP do cliente | Entregas / JSON Realtime injetado |
| --- | ---: | ---: | ---: | ---: |
| Investigação | 59 / 57 / 33 | 99 | 87.373 B | 120 / 45.600 B |
| Combate | 12 / 98 / 241 | 995 | 95.149 B | 240 / 91.200 B |
| Intensa | 142 / 130 / 339 | 1.365 | 215.710 B | 240 / 91.200 B |
| Quente | 0 / 57 / 33, mais 10 Storage info | 99 | 36.286 B | 120 / 45.600 B |

As sessões modelam as operações mecânicas observadas, não um replay integrado da UI. A investigação completa inclui NPCs e pistas, e as intensas incluem criação/visibilidade de conteúdo, dano, cura, condições e rituais. Esses trechos ainda não têm frequência medida e custo integrado e ficam fora dos totais. Auth, polling, Vercel, mídia fria, refresh e custos SQL da trajetória não entram no total de corpos da tabela. O parâmetro de 4 h dá a duração do roteiro, e o modelo de repouso fornece o tráfego periódico em separado. A referência de mídia de seis usuários permanece o V2.

## 15. Desperdícios comprovados

- **No-op de autosave.** O coordenador marca o rascunho sujo após cada edição. Se o conjunto volta ao valor original antes do flush, ainda envia 1 PATCH. O UPDATE equivalente aumentou revisão e propagou uma projeção de equipe. Há ganho plausível de 660 B de corpo de resposta e 534 B de envio por ocorrência no fixture.
- **Composição de combate intacta ao editar título.** A RPC reconstrói 2 equipes e 16 posições. A diferença de 36 mutações é interna ao banco. O corpo retornado foi pequeno e o benefício esperado é de CPU, I/O e contenção.
- **Projeção de conta.** A resposta inclui campos fora do conjunto observado de uso da UI. A variante explícita com cinco campos reduziu 61 B no JSON SQL. É o desperdício com maior frequência dedutível pelo temporizador.
- **Catálogo integral.** A diferença entre 70.859 B e 5.122 B prova o custo da forma do payload. A UI usa detalhes em certas interações. A diferença completa é um limite técnico, com economia funcional pendente de comparativo de resumo e detalhe.

Na recarga de token, no histórico e na rolagem consolidada, as provas desta rodada demonstraram deduplicação ou idempotência. Conserve esses caminhos.

## 16. Ranking

O [backlog priorizado](../performance/OPTIMIZATION_BACKLOG.md) contém dez intervenções, com frequência, estimativa unitária, arquivos, migração, risco e rollback. A ordem recomendada começa por autosave e projeção de Auth (baixo risco e mudança isolável), segue por composição de encontro e catálogos, depois analisa refetches, projeções de resposta, rotinas de fundo e contexto interno de início de combate. Nenhum P0 foi comprovado nesta rodada.

## 17. Filtro MESA LOW EGRESS

| Regra | Diagnóstico | Correção ou cuidado |
| --- | --- | --- |
| E04 | Conta lê todas as colunas repetidamente. Catálogo integral transfere dados grandes | Projeção explícita da conta. Separar lista e detalhe após verificar a UI |
| E07 e E10 | Autosave voltou ao estado inicial. Edição exclusiva de título reconstrói composição | Supressão de diff vazio e gravação granular mantendo revisão e transação |
| E13 e E21 | Save volta com ficha completa. Catálogos e contexto de combate incluem documentos amplos | Confirmar os campos necessários e medir o novo contrato antes de adotá-lo |
| E06, E09, E12 e E28 | Hipóteses de concorrência entre relógio/foco/reconexão, refetch e volume de avisos | Medir duplicata real. Preservar revalidação, cleanup e autorização |
| E01–E03, E08, E11, E14–E20, E22–E27, E29–E32 | Nenhuma violação nova comprovada no recorte. Cobertura parcial por ação | Verificar superfícies pendentes na próxima coleta e manter testes de segurança e cache |

E05 permanece em observação para carregar fichas amplas em consumidores de resumo e manutenção em montagem. Os [orçamentos](../performance/NETWORK_BUDGETS.md) foram atualizados com limites regressivos apenas no recorte conhecido. O uso dos jogadores permanece livre.

## 18. Projeção mensal

Corpos de resposta do modelo parcial de investigação, combate, intensa e quente. Mídia em colunas próprias, conforme o V2. MB decimais.

| Sessões/mês, seis pessoas | Investigação | Combate | Intensa | Quente | Imagens Fases A+B, roteiro V2 | Imagens Fase C quente, teste local |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 0,349 | 0,381 | 0,863 | 0,145 | 37,60 | 9,64 |
| 8 | 0,699 | 0,761 | 1,726 | 0,290 | 75,20 | 19,28 |
| 12 | 1,048 | 1,142 | 2,589 | 0,435 | 112,80 | 28,92 |
| 16 | 1,398 | 1,522 | 3,451 | 0,581 | 150,40 | 38,56 |

Por serviço, use os vetores do JSON e multiplique pelo número de sessões de cada intensidade. REST e RPC ficam no vetor de banco do cliente. Storage separa corpos de metadados e mídia. Auth, Edge e Realtime têm vetores próprios. Cached Egress do provedor depende da classificação do servidor, e o zero de corpo no cache em memória do navegador indica ausência de transferência nesse caso. Vercel serve HTML, JS, CSS e estáticos em uma conta separada. A evidência atual não permite decompor o Egress faturado pelos serviços nem calcular sua margem mensal real. [Egress e franquias Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/egress)

Desenvolvimento e testes locais desta auditoria adicionam **0 B de Egress de produção**. Para desenvolvimento hospedado, manutenção, novos uploads e downloads resultantes, mantenha linha separada com a frequência observada no painel. Upload é entrada. A confirmação e leituras após upload podem gerar Egress. O saldo de referência da captura da Fase D no V2 é **4,56/5 GB usados sem cache e 0,11/5 GB com cache**, arredondados, com cerca de 440 MB sem cache disponíveis naquele painel. O modelo não autoriza consumo adicional a partir de uma captura antiga.

Como limite unitário, a projeção de conta que preserva nome reduziu 61 B de JSON SQL. Se os seis perfis permanecerem ativos por quatro horas e consultarem a cada minuto, 1.440 leituras produziriam uma diferença sintética de 87.840 B por sessão e 0,351/0,703/1,054/1,405 MB em 4/8/12/16 sessões. Combine economias de outros itens apenas depois de medir frequência e sobreposição. Mudar o título pouparia 36 mutações internas por ocorrência equivalente. O total mensal recuperável por correções é indeterminado.

## 19. Plano de implementação

1. **Imediatos.** Comparar autosave sem diferença e reduzir projeção de conta. Valide revisão, expiração, troca de conta e revogação.
2. **Leituras e cache.** Prototipar projeção de listas e hidratação seletiva. Conferir campos de pesquisa, atribuição e cálculo mecânico.
3. **Escritas e Realtime.** Manter composição de combate ao editar título e medir granularidade, reconciliação e resposta de autosave. Testar concorrência, autorização, RLS e Realtime por papel.
4. **Banco e Edge.** Medir a necessidade do snapshot integral de iniciativa e o custo das rotinas de fundo. Planejar mudança de SQL e versão de função somente se comprovada e autorizada.
5. **Validação.** Repetir a bancada por ação, comparar corpos e custo SQL, homologar fluxo integrado e documentar rollback. Os arquivos e critérios de aceitação estão no backlog.

## 20. Limitações e próxima coleta

- **Cobertura.** 212 entradas inventariadas não tiveram medição direta nova. As ações restantes têm análise de código ou ausência indicada. A linha de base tem fixtures de 1 e 6 consumidores e não mede consumo total de cada tela no desktop e no móvel.
- **Consumo efetivo.** Corpos sintéticos, JSON de linhas SQL e payload injetado não equivalem à transferência HTTP com compressão e cabeçalhos, bytes WebSocket/TLS ou Egress cobrado.
- **Instrumentação integrada.** Para fechar lacunas, use o navegador local com duas contas distintas e dados sintéticos. Abra uma janela de repouso isolada, anote o identificador da ação e faça uma única interação. Capture subtotais do Network, incluindo transferência, decoded body, status, Initiator, ações paralelas e a aba de frames WebSocket. Repita com cache quente/expirado, F5, foco, reconexão, viewport móvel e 1/6 usuários. Exporte somente totais e rotas normalizadas sem dados privados ou URLs assinadas.
- **Banco hospedado.** Em janela autorizada, colha snapshots somente leitura de `pg_stat_statements` por `queryid`, `pg_stat_user_tables` e `pg_stat_user_indexes` antes/depois. Use `pg_stat_activity` em agregado, sem textos privados. Separe atividade concorrente da ação, preservando as estatísticas. Compare `EXPLAIN` de SELECT específico em local/staging. RLS, funções e triggers podem alterar os planos por perfil.
- **Ambiente publicado.** Sem consultas novas aos serviços do MESA, carga, migração ou mudança de configuração. Use medições compactas de produção apenas quando necessárias, autorizadas e dentro do saldo e reservas confirmados.

## 21. Fontes

- Código e testes locais, [relatório de Egress V2](RELATORIO_EGRESS_MESA_V2.md), [relatório consolidado anterior](../RELATORIO_OTIMIZACAO_DESEMPENHO.md) e [política permanente](../performance/MESA_LOW_EGRESS.md).
- [Egress Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [pg_stat_statements](https://supabase.com/docs/guides/database/extensions/pg_stat_statements), [Inspect](https://supabase.com/docs/guides/observability/inspect), [Query plans](https://supabase.com/docs/guides/api/query-plans).
- [Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), [Realtime Broadcast](https://supabase.com/docs/guides/realtime/broadcast), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults), [Cache HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching).

## 22. Conclusão

Um bom primeiro lote suprime a gravação sem mudança e explicita a projeção de conta. A alteração de combate mais promissora evita a reconstrução de composição em edições de título, com ganho comprovado no banco local. Os demais itens devem avançar com medição por cenário, principalmente intervalos de repouso, clientes reais e tráfego no fluxo completo.

**Validação.** `npm test`: 377 aprovados. A suíte registrou aviso de porta HMR Vite já em uso durante execução concorrente, com todos os testes concluídos. `bench-action-costs.mjs --check`: 138 cenários determinísticos conferidos. Referências saem com contadores reproduzíveis e latências informativas.

**Impacto de recursos.** Instrumentação e relatórios locais. A alteração não modifica o comportamento de rede da aplicação.

## Fase 1 — Correção de desperdícios comprovados

03/12/2026, horário de Brasília. A linha de base V3 foi preservada. A bancada direcionada usou os módulos anteriores de `67fafd9`, o mesmo SDK com transporte sintético e PostgreSQL local via PGlite. O benchmark da Fase 1 executa só os casos abaixo. A matriz tem registros adicionais identificados por `Fase 1 / antes` e `Fase 1 / depois`.

| Cenário local | Antes → depois | Economia na fixture |
| --- | --- | --- |
| Autosave sem alteração efetiva | 1 PATCH → 0. 534 B enviados e 660 B recebidos → 0 | 1 requisição REST, 534 B de envio, 660 B de resposta e 2 atualizações SQL por ocorrência equivalente |
| Autosave legítimo | 1 PATCH com 542 B de envio nos dois casos. Resposta HTTP 748 → 641 B. JSON SQL 4.145 → 3.930 B, com 2 atualizações nos dois casos | 107 B de corpo de resposta na fixture do SDK. Economia de 215 B no JSON SQL medido separadamente. Zero releituras adicionais |
| Uma validação de conta | 1 GET nos dois casos. Resposta HTTP 161 → 134 B. JSON SQL 197 → 136 B | 27 B de corpo HTTP e 61 B de JSON SQL, medidas separadas |
| Foco e polling coincidem | 2 GETs → 1. Resposta HTTP 322 → 134 B | 1 GET e 188 B de corpo de resposta contando a projeção menor |
| Foco, polling e reconexão coincidem | Os três gatilhos usam 1 GET de 134 B depois da mudança | Reconexão isolada também revalida. Resposta concluída sai da posição em voo e o próximo gatilho consulta o servidor |
| Só o título de combate de 16 participantes muda | 1 RPC de gravação nos dois casos, com 2.852 B de envio e 38 B de resposta na fixture. 18 inserções, 1 atualização e 18 exclusões → 1 atualização. 221 scans → 37 | 36 mutações e 184 scans locais evitados. O retorno SQL manteve 62 B |

Os números de HTTP são corpos da fixture sem cabeçalhos, compressão ou latência entre regiões. As medições SQL são separadas. Um scan pode incluir leitura interna de função ou trigger. Não houve chamadas adicionais a endpoints do serviço Auth. O carregamento de combate após gravar e a atualização da lista continuam no fluxo existente. A duração por cenário está em `phase1Comparison` no [JSON](../performance/NETWORK_BASELINE.json). A medição de latência local inclui ruído de agendamento e aquecimento. No autosave sem mudança, as duas mutações de tabelas publicadas foram eliminadas. Na edição do título, a mutação de tabela publicada permaneceu uma. Essas contagens descrevem o catálogo local de publicação. Entregas Realtime e Egress faturado ficaram fora da coleta.

Na execução isolada, o SQL para editar só o título mediu 11,50 → 6,14 ms. O foco com polling simultâneo no jogador mediu 2,82 → 0,35 ms no adaptador. O autosave é sensível ao agendamento do flush e variou mesmo quando o PATCH foi eliminado. São amostras locais individuais. A edição legítima de composição conservou 37 mutações e passou de 221 para 224 scans nesse cenário por causa da comparação inicial.

### Comportamento e segurança

- **Autosave sem mudança.** O coordenador prepara o payload com as validações e normalizações usuais e compara o resultado com a versão confirmada. Campos JSON com a mesma estrutura e ordem diferente de chaves são equivalentes. Alteração enviada enquanto o usuário volta ao valor anterior exige uma nova gravação após a confirmação do primeiro PATCH. A fila de recursos, o controle de revisão, a reconciliação e o rascunho em conflito foram exercitados.
- **Confirmação da ficha.** A resposta preserva `id`, nome, conceito ou notas, revisão, `updated_at` e `sheet_data` autoritativo, incluindo valores do servidor. O repositório reaproveita os metadados já conhecidos da linha protegida por revisão. A projeção de itens de inventário segue seu contrato próprio.
- **Conta.** A resposta usa `user_id`, `role`, `active`, `must_change_password` e `display_name`. Consultas concorrentes compartilham apenas a operação em voo da mesma credencial válida. Troca de conta, credencial substituída e logout descartam respostas antigas. A troca de senha exige uma leitura nova após a mutação. O intervalo de polling continua em 60 segundos. A reconexão isolada pode adicionar 1 GET de revalidação em comparação com o código anterior.
- **Combate.** A mesma RPC, `save_encounter_v2`, mantém as verificações de mestre, conta, campanha arquivada, estado preparado, revisão e vínculos válidos. A comparação da composição respeita a ordem das equipes e compara os participantes por ID. Um título diferente atualiza apenas o encontro e a revisão. Repetir título e composição equivalentes deixa a revisão intacta. O teste local verificou snapshots das equipes e participantes, inclusive iniciativa, ordem, status e vínculo de token. Mudanças reais de composição mantêm a transação anterior. Uma atualização diferencial foi avaliada e fica para outro recorte, pois envolveria as restrições de ordem, vínculos e instâncias.

### Migração e rollback

A otimização de combate requer [`20261210121000_encounter_title_only_update.sql`](../../supabase/migrations/20261210121000_encounter_title_only_update.sql). A migração usa `CREATE OR REPLACE` com assinatura e grants existentes, foi exercitada em PGlite e fica pendente de aplicação autorizada. Nenhuma Edge Function precisa de republicação.

O ponto local de rollback é a tag `mesa-low-egress-fase1-base` em `67fafd9`. Use esse snapshot para restaurar o frontend da fase, preservando as medições e os documentos em seu checkout atual. Em produção, a versão de referência para as sessões continua em `e7de81a`. Se a migração vier a ser aplicada, reverta por uma migração compensatória que restaure a definição anterior de `public.save_encounter_v2`. A função pré-Fase 1 está em [`20261207120000_encounter_combat_v2.sql`](../../supabase/migrations/20261207120000_encounter_combat_v2.sql).

Para separar uma cópia local do frontend anterior e gerar o SQL compensatório em arquivo temporário:

```powershell
git worktree add --detach ../MESA-fase1-rollback mesa-low-egress-fase1-base
$source = git show mesa-low-egress-fase1-base:supabase/migrations/20261207120000_encounter_combat_v2.sql | Out-String
$definition = [regex]::Match($source, '(?s)create function public\.save_encounter_v2\(.*?end \$\$;')
if (!$definition.Success) { throw 'Definição anterior não encontrada.' }
$rollback = $definition.Value -replace '^create function', 'create or replace function'
$target = Join-Path $env:TEMP 'mesa-fase1-rollback.sql'
[IO.File]::WriteAllLines($target, [string[]]@('begin;', $rollback, 'commit;'))
```

Na reversão SQL, revise o arquivo temporário e, se autorizada a operação, publique-o como uma migração posterior à migração de título na instância escolhida para rollback. Valide depois título e composição como mestre, negativa ao jogador e proteção de revisão. O histórico de migrações aplicadas deve refletir ambos os passos. Nenhuma ação de rollback remoto foi necessária nesta entrega.

### Impacto de recursos

A fase reduz requisições REST redundantes, corpos HTTP e escritas locais conforme o comparativo. O custo de banco para o título cai independentemente de Egress. Possíveis envios de Realtime dependem de publicação, filtros e assinaturas. Os maiores riscos a homologar são a revalidação em reconexões reais e a aplicação da migração ao catálogo de um ambiente autorizado. A implementação não altera produção, a flag de persistência, o design ou as mecânicas.

### Arquivos e verificação

- Autosave e resposta projetada no [coordenador](../../src/lib/sheet-write-coordinator.js) e no [repositório](../../src/lib/character-repository.js).
- Projeção e deduplicação no [serviço de conta](../../src/lib/managed-account-check.js), no [provedor de autenticação](../../src/context/AuthContext.jsx) e na [troca de senha](../../src/pages/PasswordPage.jsx).
- Caminho granular de combate na [migração SQL](../../supabase/migrations/20261210121000_encounter_title_only_update.sql).
- Testes de [conta](../../tests/managed-account-check.test.mjs), [autosave](../../tests/sheet-write-coordinator.test.mjs), [confirmação e cache](../../tests/query-cache.test.mjs), [RPC de combate](../../tests/low-egress-phase1-db.test.mjs) e [cadeia de migrações](../../tests/migration25-chain.test.mjs).
- [Benchmark da fase](../../scripts/bench-low-egress-phase1.mjs) e [checagem do contrato V3](../../scripts/bench-action-costs.mjs), com as fixtures do [SDK](../../scripts/lib/action-audit-fixture.mjs) e [SQL](../../scripts/lib/action-audit-sql.mjs).
- [Matriz](../performance/ACTION_NETWORK_COSTS.csv), [linha de base](../performance/NETWORK_BASELINE.json), [orçamentos](../performance/NETWORK_BUDGETS.md) e [backlog](../performance/OPTIMIZATION_BACKLOG.md).

`npm test` passou com 386 testes. `npm run build` e `git diff --check` passaram. O contrato V3 conferiu 138 cenários. A fase adicionou 30 linhas comparativas às 422 linhas históricas da matriz.

```powershell
node scripts/bench-low-egress-phase1.mjs
node scripts/bench-action-costs.mjs --check
npm test
npm run build
git diff --check
```

## Fase 2 — Consultas, cache e payloads

03/12/2026, horário de Brasília. Comparação com a Fase 1 local no ponto de restauração **b5979b6**. A versão de referência em produção continua sendo **e7de81a**. A execução desta fase usou exclusivamente o ambiente local.

O catálogo de itens é consultado quando **Itens** está visível na ficha. **Meus Itens** continua usando o inventário, as Criações vinculadas e as regras da ficha. A projeção oficial conserva `id`, `section`, `subgroup`, `name` e `data`. Os campos redundantes de categoria e espaço na linha saíram da resposta. A busca e os filtros usam nome e agrupamento. O card, sua descrição, as escolhas e a cópia usada no inventário mantêm `data` completo, inclusive os campos necessários a equipamento, modificação, maldição e ataque. Pesquisar e abrir dez detalhes usa a resposta já carregada.

A aba **Criaturas** recebe somente criaturas e outras entidades com os campos da lista, inclusive a referência que sinaliza importação de Criações. Abrir a ficha usa a leitura autoritativa existente. Duplicar lê somente a ficha de origem com autorização atual e preserva notas e dados da ficha. Cada **Segredo do mestre** é consultado quando o usuário abre seu editor pela primeira vez. O editor preserva o rascunho ao fechar e reabrir, e a atualização continua condicionada à revisão no banco.

A lista de NPCs simples da campanha e o seletor do Tabletop compartilham a projeção por identidade e campanha. Alterações locais confirmadas revalidam essa lista. Alterar só o nome reaproveita os metadados das imagens existentes. O seletor de fichas para atribuir um NPC começa a consultar quando o formulário é aberto. Reusa apenas uma Biblioteca pessoal válida do mesmo escopo e, caso contrário, busca `id,name`. A cópia continua passando pela RPC autorizada, com o mesmo comando idempotente.

Biblioteca, participantes, Central do Mestre e elenco foram conferidos nos pontos que alimentam esses fluxos. Continuam usando resumos onde bastam. Fichas integrais, retratos autorizados, recursos, condições e revisões continuam disponíveis para as superfícies mecânicas. A hidratação do elenco segue agrupada e a ordem de iniciativa mantém as mesmas projeções por papel.

### Comparação principal

Mestre isolado, cache frio. HTTP e SQL são contados separadamente. JSON é o corpo descomprimido da resposta. Transferência é a soma observável no socket em loopback, incluindo cabeçalhos, gzip e corpo de RPC no envio. A economia percentual usa transferência. As latências são amostras locais em milissegundos e variam com aquecimento e agendamento.

| Ação | HTTP antes → depois | SQL antes → depois | JSON antes → depois | Transferência antes → depois | Economia | Tempo local antes → depois | Cache e evidência |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Meus Itens, catálogo fechado | 1 → 0 | 1 → 0 | 70.859 → 0 B | 16.902 → 0 B | 100% | 47,97 → 0,02 | Parcela do catálogo. Inventário fora dessa contagem |
| Itens, busca e dez detalhes | 1 → 1 | 1 → 1 | 70.859 → 67.948 B | 16.902 → 16.673 B | 1,4% | 18,39 → 26,38 | 106 linhas. Busca e detalhes locais. Revisita quente com zero GET |
| Criaturas, segredos fechados | 9 → 3 | 9 → 3 | 76.725 → 3.496 B | 6.139 → 1.477 B | 75,9% | 92,15 → 27,77 | Resumo e participantes da Central incluídos. 55 → 33 linhas SQL |
| Criaturas e um segredo aberto | 9 → 4 | 9 → 4 | 76.725 → 3.583 B | 6.139 → 1.900 B | 69,1% | 75,73 → 35,09 | 6 → 1 GET de segredos. Autorização conferida ao iniciar o editor |
| Criaturas e seis segredos abertos | 9 → 9 | 9 → 9 | 76.725 → 4.018 B | 6.139 → 4.011 B | 34,7% | 86,71 → 66,74 | Seis aberturas deliberadas. Projeções de criaturas e segredos reduzidas |
| Origem e releituras ao duplicar criatura | 13 → 8 | 13 → 8 | 151.928 → 11.434 B | 9.630 → 4.523 B | 53,0% | 125,32 → 71,45 | Inclui a leitura fresca da origem e o refresh após a operação. INSERT comum fora da medição |
| Tabletop → NPCs simples → retorno | 3 → 2 | 3 → 2 | 102.483 → 100.946 B | 75.869 → 75.344 B | 0,7% | 78,41 → 40,72 | Projeção compartilhada e lote de mídia. Base64 98.304 B nos dois casos |
| Seletor de fichas fechado | 1 → 0 | 1 → 0 | 80 → 0 B | 362 → 0 B | 100% | 9,76 → 0,00 | A leitura é ativada ao abrir o formulário |
| Seletor aberto, Biblioteca fria | 1 → 1 | 1 → 1 | 80 → 80 B | 362 → 362 B | 0% | 12,13 → 11,04 | GET `id,name` no servidor |
| Biblioteca → seletor → atribuição | 3 → 2 | 3 → 2 | 306 → 226 B | 1.364 → 1.002 B | 26,5% | 74,18 → 46,19 | Reuso da consulta pessoal já feita. Mesma RPC de atribuição, transação desfeita na fixture |

Em revisita quente do mestre, **Criaturas** com os segredos fechados passou de 6 GETs e 3.110 B para zero. Abrir um segredo na revisita passou de 6 para 1 GET, 3.110 → 423 B. O retorno pelo painel de NPCs passou de 1 GET e 518 B para zero. O caminho Biblioteca → seletor eliminou o GET de 362 B na revisita. O catálogo aberto reaproveitou a leitura nos dois estados do código. **Meus Itens** já aberto tinha zero requisições adicionais do catálogo a quente.

O elenco com os participantes continuou em 2 GETs agrupados e 1 RPC a frio, com zero solicitação na revisita válida. Abrir ficha integral manteve 1 GET a frio e zero a quente. Combate e iniciativa mantiveram 1 RPC de leitura na remontagem por papel. As seis contas em loopback confirmaram **6 → 0** GETs de catálogo se todos ficam em Meus Itens e **101.412 → 100.038 B** no conjunto quando todos abrem Itens. O recorte privado de criaturas e o seletor com atribuição foram executados pelo mestre. A bancada verificou que jogador não recebe segredos, criaturas privadas, miniaturas privadas da fixture ou campos exclusivos de iniciativa do mestre.

### Alternativas medidas

- O índice visual do catálogo ficou em 2.723 B de transferência. Dez detalhes buscaram 9.421 B no total com uma consulta por item ou 5.397 B com um lote ideal. A primeira opção abre 11 requisições e a segunda depende de conhecer as escolhas antecipadamente. Abrir todos os detalhes mesmo com um lote resultou em 19.984 B, ante 16.673 B da leitura agrupada adotada. Servir o catálogo no bundle também duplicaria a origem. Uma distribuição estática precisaria da verificação prevista em [LICENCIAMENTO.md](../../LICENCIAMENTO.md).
- Consultar apenas retratos dos NPCs simples reduziria o lote frio de 75.344 para 38.109 B na fixture. A visita a um editor chegaria a 47.830 B. Abrir todos os editores, ainda agrupando todos os tokens em uma consulta só, somaria 75.764 B e três GETs. A fase conservou o lote inicial para evitar acréscimo no fluxo completo e manter as imagens dos editores disponíveis.
- Criações, rituais, inventário em uso, metadados de cenas e histórico permanecem nos caminhos que já os atendem. A etapa não mostrou ganho comprovado em dividir esses dados ou a ficha usada pelo elenco mecânico.

### Cache, autorização e impacto de recursos

| Dado | Política aplicada |
| --- | --- |
| Catálogo oficial | Cache TanStack em memória de 30 minutos. Deduplicação pela chave existente. Só habilitado na subaba Itens da ficha ativa. Sem refetch automático por foco ou reconexão de consulta concluída |
| Resumo de criaturas | 20 segundos, chave isolada por identidade e campanha. Revalidação granular junto da campanha e após a criação/duplicação |
| NPCs narrativos | Cache compartilhado de 30 segundos. Releitura após gravação e na recuperação já existente do Tabletop |
| Segredo e seletor de ficha | Segredo valida na primeira abertura por montagem. Seletor reusa Biblioteca pessoal se válida por até 30 segundos. O servidor decide a autorização da cópia e a revisão no save do segredo |
| Coleta de cache | Janela TanStack de 10 minutos após perder observadores. Mudança de identidade limpa o cache. A perda de acesso remove consultas vinculadas à campanha |

Impacto observado em REST e comandos SQL de topo, com duas fontes de economia claras sob MESA-E04, E05, E06, E21 e E29. Acesso atual, rejeições por RLS e revisão de escrita foram preservados sob MESA-E11, E19 e E24. A matriz distingue JSON, Base64, transferência observável, RPC e SQL conforme MESA-E25 e E30. Nenhum serviço adicional ou armazenamento persistente foi introduzido nesta fase. Otimizações anteriores de autosave, mídia, regras e sincronização continuam aplicáveis.

### Cobertura, arquivos e restauração

A comparação acrescentou **128 linhas em 13 cenários**. Os cenários incluem inventário sem catálogo, catálogo com busca e dez detalhes, criaturas com zero, um ou seis segredos, leitura de origem ao duplicar, navegação Tabletop/NPCs, seletor fechado, seletor frio e atribuição com a Biblioteca em cache. Elenco, ficha e combate/iniciativa foram controles. A bancada usa HTTP local, PGlite e caches TanStack independentes por conta. Em seis contas o SQL da fixture é serializado. A coleta cobre a bancada local. As medições em navegador hospedado, WebSocket e Egress faturado ficam para homologação autorizada.

- Frontend. [CharacterSheet](../../src/components/character/CharacterSheet.jsx), [ContentPanel](../../src/components/character/ContentPanel.jsx), [FullNpcPanel](../../src/components/npcs/FullNpcPanel.jsx), [NarrativeNpcPanel](../../src/components/npcs/NarrativeNpcPanel.jsx), [consultas](../../src/lib/mesa-queries.js), [CampaignPage](../../src/pages/CampaignPage.jsx) e [TabletopPage](../../src/pages/TabletopPage.jsx).
- Bancada e regressões. [Benchmark Fase 2](../../scripts/bench-low-egress-phase2.mjs), [fixture SQL](../../scripts/lib/action-audit-sql.mjs), [gravador V3](../../scripts/bench-action-costs.mjs), [teste do catálogo](../../tests/low-egress-phase2-catalog.test.mjs) e [testes de cache](../../tests/query-cache.test.mjs).
- Evidência. [Matriz](../performance/ACTION_NETWORK_COSTS.csv), [linha de base com contagens por conta](../performance/NETWORK_BASELINE.json), [orçamentos](../performance/NETWORK_BUDGETS.md) e [backlog](../performance/OPTIMIZATION_BACKLOG.md).

A Fase 2 exige zero migrações e zero republicações de Edge Functions. A migração de título de combate preparada na Fase 1 pertence àquele recorte. O rollback local do frontend pode ser conferido num checkout isolado a partir da tag `mesa-low-egress-fase2-base`, que contém a íntegra da Fase 1. A homologação visual, a reconexão hospedada e os bytes faturados ficam pendentes de uma janela de teste autorizada. Os ensaios locais mostraram que manter todos os detalhes agrupados reduz o risco de latência acumulada de múltiplas consultas, ainda que a primeira abertura transfira a carga completa projetada.

A reversão no checkout atual precisa apenas dos sete arquivos de frontend. Preserve eventuais edições posteriores nesses caminhos antes de restaurar o snapshot.

```powershell
git restore --source mesa-low-egress-fase2-base -- src/components/character/CharacterSheet.jsx src/components/character/ContentPanel.jsx src/components/npcs/FullNpcPanel.jsx src/components/npcs/NarrativeNpcPanel.jsx src/lib/mesa-queries.js src/pages/CampaignPage.jsx src/pages/TabletopPage.jsx
```

O checkout isolado permite consultar a versão da Fase 1 com suas próprias evidências.

```powershell
git show --no-patch --oneline mesa-low-egress-fase2-base
git worktree add --detach ../MESA-fase2-rollback mesa-low-egress-fase2-base
```

`npm test` aprovou **389 testes**, incluindo três regressões desta fase. `npm run build` e `git diff --check` passaram. O contrato da auditoria V3 conferiu 138 cenários. A matriz preserva as 422 linhas históricas e as 30 da Fase 1.

```powershell
node scripts/bench-low-egress-phase2.mjs
node scripts/bench-action-costs.mjs --check
npm test
npm run build
git diff --check
```

## Fase 3 — Realtime, revalidações e atividades em repouso

03/12/2026, horário de Brasília. A versão de referência em produção segue em **e7de81a** para a sessão de domingo, **06/12/2026**. A comparação partiu do snapshot local **1edb9c0**, que preserva as Fases 1 e 2 e suas evidências.

### Desperdícios comprovados e correções

- **Avisos tardios de cena.** A ativação modifica duas cenas e a campanha no SQL. Se os avisos de cena chegavam depois da leitura disparada pela campanha, cada cliente consultava a lista novamente. Agora o agrupador usa o ID e a revisão do aviso como referência e descarta somente a leitura já coberta por uma versão obtida sob RLS ou por uma mutação confirmada. A decisão é refeita ao fim da janela existente de 100 ms. A interface continua usando os dados autorizados da consulta. Avisos incompletos, revisões novas, campanha, foco, online e reconexão seguem seus caminhos de recuperação. A montagem e a reentrada conservam a leitura inicial e a recuperação após inscrição tardia.
- **Edições pequenas de token.** Estado visual, nome, revelação de nome e imagem usam a linha já retornada pelo PATCH com controle de revisão. A linha passa pelo atualizador existente de tokens na cena e no escopo atuais, inclusive a proteção contra revisões antigas e remoções. Criação de token, mutações de ficha ligadas à aparência e reconciliação quando o retorno é insuficiente conservam suas leituras. A opção de imagem mantém o resolvedor e a invalidação de bytes existentes.
- **Limpeza de mídia em voo.** Entrada do mestre e online podem consultar a mesma fila de conta antes que a primeira leitura termine. Chamadas concorrentes no mesmo cliente e escopo passam a compartilhar a listagem, a remoção e a confirmação. Uma operação que enfileira um arquivo durante a execução solicita uma única releitura posterior. A limpeza verifica o escopo novamente antes de remover ou confirmar. Editar metadados de cena sem retirar mapa ou capa deixa de consultar a fila. A sonda de recuperação, as permissões e as regras de confirmação existentes continuam válidas. Armazenamento e arquivos reais ficaram fora da bancada.

### Comparação com um mestre e cinco jogadores

Os seis clientes observaram a mesma cena ativa. HTTP registra corpos da fixture local com SDK real. A coluna WebSocket mede quadro de texto e JSON entregues em loopback, do servidor sintético ao cliente. O PGlite mediu o SQL de topo e as mutações em trilhas independentes. O tempo é o total de uma passagem local com disparos virtuais. A latência variou entre execuções e exige medição própria no ambiente hospedado.

| Cenário | HTTP antes → depois | Corpos recebidos antes → depois | Realtime recebido | Tempo local antes → depois |
| --- | --- | ---: | --- | ---: |
| Troca de cena, avisos tardios | 19 → 13 GETs | 48.386 → 45.613 B | 13 entregas e 6.093 B nos dois ensaios | 27,19 → 108,41 ms |
| Troca de cena, avisos no mesmo grupo | 13 → 13 GETs | 45.613 → 45.613 B | 13 entregas e 6.093 B em ambos | 11,21 → 45,48 ms |
| Foco, online e reinscrição, recorte campanha/cena/tokens | 18 → 18 GETs | 47.023 → 47.023 B | 6 reinscrições no adaptador nos dois casos | 13,09 → 103,45 ms |
| Estado visual de um token entre 16 | 1 PATCH + 1 GET → 1 PATCH | 7.505 → 412 B | 6 entregas e 3.234 B em ambos | 2,86 → 12,49 ms |
| Dois gatilhos de limpeza, fila vazia | 2 → 1 RPC | 4 → 2 B | 0 | 16,72 → 29,73 ms |
| Dois gatilhos de limpeza, fila sintética | 4 RPC + 2 Storage → 2 RPC + 1 Storage | 162 → 81 B | 0 | 32,94 → 92,25 ms |
| Editar só o nome da cena | 1 PATCH + 1 RPC → 1 PATCH | 404 → 402 B | Fora deste ensaio | 17,05 → 38,75 ms |
| Leitura de combate com 16 participantes | 6 → 6 RPCs | 23.813 → 23.813 B | Fora deste ensaio | 6,79 → 30,72 ms |
| Uma validação de conta por cliente | 6 → 6 GETs REST | 804 → 804 B | Fora deste ensaio | 5,79 → 47,04 ms |

A economia de corpo HTTP foi de **2.773 B (5,7%)** na troca com avisos tardios e **7.093 B (94,5%)** na edição visual do token. Na troca tardia isolada, o mestre passou de 4 para 3 GETs e poupou 788 B. O jogador passou de 3 para 2 GETs e poupou 397 B. Seis clientes tiveram **6 → 0 releituras idênticas** nesse roteiro. Cada cliente atualizou a cena uma vez nos dois ensaios.

As seis releituras evitadas correspondem a seis SELECTs de topo da cena na fixture. Na edição visual, a medição SQL mostrou uma linha retornada pelo UPDATE e 16 linhas pelo SELECT eliminado. A consulta vazia de manutenção fez um scan SQL por RPC. O ensaio com arquivos pendentes simulou Storage e confirmação pelo SDK e conserva a contagem HTTP separada.

### Inscrições, eventos e fan-out

| Canal ou conjunto | Resultado da revisão dirigida |
| --- | --- |
| Campanha, cenas e vínculos | O Tabletop conserva a assinatura da campanha e a de cenas, com filtros e cleanup existentes. Inscrição em campanha segue necessária para ativação ou remoção da cena ativa, inclusive quando os jogadores só veem a nova cena |
| Tokens e fichas flutuantes | A inscrição de token é por cena e remonta ao trocar. Fichas escutam o ID da linha editável, inclusive quando flutuantes. O evento íntegro conserva o patch granular. O fallback de revisão ou perda de evento mantém o snapshot |
| Equipe, recursos, condições e inventário | A equipe aplica patch em recursos e condições. A projeção de ação alimenta notificações e o cache local. Revisão mecânica e revisão de inventário são reconciliadas quando necessário. O movimento, a rotação e o redimensionamento conservam a confirmação ao fim do gesto |
| Combate, iniciativa, identidade e status | O painel de encontro abastece o estado ativo do Tabletop. O mestre recebe seu canal de cartões. O jogador recebe a projeção restrita e solicita cartões de status permitidos em lote. Revogação e perda de conexão preservam a reconciliação |
| Rolagens | Painel e ficha já compartilham o canal autorizado do histórico. A última liberação faz cleanup. A ficha e a mesa preservam os escopos próprios de leitura |
| Dashboard e Biblioteca | Canal por usuário e modo com teardown na troca. O repouso conserva a verificação necessária da conta |

A ativação registrou **3 mutações em tabelas publicadas** no PGlite, em duas cenas e uma campanha. O replay entregou **3 avisos ao mestre e 2 por jogador**, somando **13 entregas**, 6.041 B de JSON e 6.093 B com os quadros WebSocket. A edição visual teve **1 atualização de token** e **6 entregas**, 3.210 B de JSON e 3.234 B com quadros. As duas comparações mantiveram as mesmas mutações, entregas, inscrições e bytes WebSocket. O ganho está no processamento do cliente e nas requisições que deixam de ser disparadas. A abertura em dois contextos da mesma conta terminou com duas assinaturas instaladas e removidas e com **8 → 6 GETs de cena**. Os dois contextos continuaram independentes.

O teste de movimento preservou zero chamadas durante o gesto e uma RPC por confirmação. O SQL observou uma atualização de token e uma inserção em `tabletop_events` na primeira confirmação. O reenvio idempotente deixou zero novas escritas. Mutações publicadas e eventos entregues foram contabilizados separadamente. Os controles anteriores de rolagens e recursos da V3 foram reaproveitados. As suítes locais verificaram recursos, condições, ordem de iniciativa, ocultação de identidade e status, remoção de participantes, revogação, logout, troca de conta e cleanup.

A medição não apontou inscrições equivalentes que pudessem ser removidas sem combinar regras distintas de acesso ou de vida útil. A economia comprovada dispensou Broadcast privado. Comparar Broadcast hospedado exigiria medir autorização de tópico, entrega e recuperação de perda com o mesmo custo total. A Fase 3 segue com Postgres Changes. Nas duas abas da mesma conta, as validações continuam independentes. A limpeza vazia com dois gatilhos em cada aba passou de quatro para duas RPCs, mantendo uma operação por aba. A fase dispensou BroadcastChannel e eleição de líder.

### Repouso

Janelas virtuais após a abertura, com Dashboard, Biblioteca, ficha, Tabletop ou combate abertos. A sonda local de conta mediu **134 B de corpo REST por leitura** por papel. Os contadores aplicam a cadência do provedor de 60 segundos e o heartbeat padrão de 25 segundos por socket quando conectado. O modelo da aba em segundo plano usa o mesmo relógio sem throttling. Antes e depois têm os mesmos valores.

| Janela | GETs de conta por aba / seis abas | Corpo REST modelado por aba / seis abas | Tentativas de heartbeat por socket / seis sockets |
| --- | ---: | ---: | ---: |
| 5 min | 5 / 30 | 670 / 4.020 B | 12 / 72 |
| 30 min | 30 / 180 | 4.020 / 24.120 B | 72 / 432 |
| 60 min | 60 / 360 | 8.040 / 48.240 B | 144 / 864 |

A leitura de pendências de mídia ocorre na entrada, no retorno online ou após uma operação que retira arquivos. O repouso estabilizado não agenda novo trabalho de cena ou limpeza por esta fase. Ausência de conexão, eventos externos, retorno de foco, a montagem inicial e refresh Auth são trilhas separadas. O refresh e os heartbeats legítimos permanecem ativos. Pacotes de manutenção, throttling real, taxa de reconexão, renovação de assinatura, TLS, WebSocket hospedado e Egress faturado não foram medidos. Logs locais e inspeção do código não estimam o consumo real do servidor.

### Impacto de recursos, validação e rollback

A matriz acrescentou **72 linhas** que cobrem **9 cenários**, controles SQL e janelas de repouso. O recorte novo inclui avisos de cena juntos e tardios, recuperação por sinais coincidentes, PATCH visual, fila de mídia vazia ou pendente, edição sem retirada de mídia, combate de 16 e sonda de repouso. As contagens por papel e população e a latência local estão em `phase3Comparison` na [linha de base](../performance/NETWORK_BASELINE.json). O trabalho economiza REST e chamadas de manutenção sob MESA-E06, E07, E10 e E28. A autorização, isolamento e recuperação seguem MESA-E11, E12, E19 e E24. A coleta separada de SQL, HTTP e WebSocket cobre MESA-E25 e E30.

**Riscos e limites.** Avisos já cobertos economizam leituras somente quando a revisão autorizada foi confirmada antes do processamento. Se chegarem no mesmo grupo sem snapshot disponível, o GET normal permanece. O benchmark induz atrasos e entregas em loopback e usa uma passagem por papel, sem reproduzir a distribuição de latência nem o protocolo Phoenix do provedor. A sincronização ponta a ponta em navegador hospedado continua uma homologação separada.

**Arquivos.** [Sincronização e fila de mídia](../../src/lib/tabletop-scene-sync.js), [Tabletop](../../src/pages/TabletopPage.jsx), [regressões](../../tests/tabletop-scene-sync.test.mjs), [benchmark](../../scripts/bench-low-egress-phase3.mjs), [loopback](../../scripts/lib/phase3-loopback.mjs), [fixture SQL](../../scripts/lib/action-audit-sql.mjs), [gravador V3](../../scripts/bench-action-costs.mjs), [matriz](../performance/ACTION_NETWORK_COSTS.csv), [linha de base](../performance/NETWORK_BASELINE.json), [orçamentos](../performance/NETWORK_BUDGETS.md) e [backlog](../performance/OPTIMIZATION_BACKLOG.md).

O ambiente de produção, a flag de persistência e a retenção de arquivos permanecem no estado anterior. A Fase 3 exige **zero migrações e zero mudanças de Edge Functions**. `npm test` aprovou **394 testes**. O build, `git diff --check`, o benchmark direcionado e o contrato V3 de 138 cenários passaram.

O retorno da implementação aos dois arquivos de frontend da Fase 2 usa a tag local `mesa-low-egress-fase3-base`. Um checkout isolado da tag também contém as evidências e testes originais da Fase 2. Preserve alterações posteriores antes de restaurar os arquivos no checkout atual.

```powershell
git show --no-patch --oneline mesa-low-egress-fase3-base
git worktree add --detach ../MESA-fase3-rollback mesa-low-egress-fase3-base
```

```powershell
git restore --source mesa-low-egress-fase3-base -- src/lib/tabletop-scene-sync.js src/pages/TabletopPage.jsx
```

```powershell
node scripts/bench-low-egress-phase3.mjs
node scripts/bench-action-costs.mjs --check
npm test
npm run build
git diff --check
```

## Fase 4 — Edge Functions e PostgreSQL

03/12/2026, horário de Brasília. A comparação parte de **41846fb**, o snapshot local das Fases 1 a 3. A produção permanece em **e7de81a** para a sessão de domingo, **06/12/2026**, com a persistência de imagens desativada. O trabalho desta fase foi validado em fixtures locais.

### Problemas corrigidos

- **PV, PE e SAN.** A Edge `game-action` fazia leituras separadas de conta, ficha e inventário. Em cenários de campanha podia ler campanha e vínculo em chamadas adicionais. A RPC `load_resource_action_context_v1` consulta as mesmas informações no PostgreSQL em uma viagem. Contas ou alvos recusados saem antes da consulta de itens. O inventário preserva o limite de 501 linhas para detectar excesso e recusar o cálculo acima de 500. A Edge continua calculando a mecânica e usando o mesmo histórico. A transação de `record_resource_action` conserva a autorização independente, o lock, a revisão, o hash e a resposta confirmada.
- **Reenvio de rolagem.** O PostgreSQL carregava ficha e inventário mesmo quando a Edge devolvia um resultado já persistido ou rejeitava um comando expirado. A RPC existente verifica conta, comando prévio e expiração antes da carga mecânica. O reenvio retorna a rolagem completa do histórico, conserva o conflito de hash e mantém a separação entre usuários e papéis. Na rolagem nova, os itens saem com `id,data`, usados pelas regras. A revisão da ficha continua presente e confirmada na persistência. Ataque, crítico, dano, atributos, perícias e rituais continuam usando o cálculo autoritativo.
- **Início de combate.** A projeção da criatura conserva o documento integral `creature_v1` e o nome de fallback. Os demais módulos da ficha de criatura ficam fora da resposta. O NPC mantém a ficha e o inventário completos porque o cálculo e a validação usam modificadores, condições, efeitos e itens. Uma validação em conjunto substitui as seleções e atualizações individuais de iniciativa. O lote exige revisão, hash de inventário, IDs e resultado numérico válidos para todos os participantes. A reserva, os locks e os cálculos das 11 iniciativas automáticas continuam ativos.
- **Reenvio de equipamento.** A consulta de `game_actions` usada para reconhecer um comando retorna somente `request_hash`. Cura, custo, munição, modificadores, transação e resposta confirmada continuam nos fluxos anteriores. O ganho medido é o corpo da consulta de reconhecimento.

### Comparação local

Os bytes internos são corpos de JSON, sem cabeçalhos, compressão ou protocolo de produção. A coluna de navegador mede o corpo recebido pelo cliente. O tempo é uma passagem local. Para os seis clientes do teste de recursos, a duração é a maior entre as seis execuções concorrentes. A faixa de latência hospedada e o Egress faturado ficam para medição própria.

| Cenário | Navegador / Edge | REST / RPC / Auth internos antes → depois | Corpo interno recebido antes → depois | Corpo do navegador antes → depois | Tempo local antes → depois |
| --- | ---: | --- | ---: | ---: | ---: |
| PV, seis contas | 6 / 6 em ambos | 18 / 6 / 6 → 0 / 12 / 6 | 5.388 → 4.692 B | 618 → 618 B | 23,05 → 24,94 ms |
| PE, seis contas | 6 / 6 em ambos | 18 / 6 / 6 → 0 / 12 / 6 | 5.382 → 4.686 B | 612 → 612 B | 19,62 → 24,13 ms |
| SAN, seis contas | 6 / 6 em ambos | 18 / 6 / 6 → 0 / 12 / 6 | 5.382 → 4.686 B | 618 → 618 B | 18,66 → 24,23 ms |
| Reenvio de perícia, jogador | 1 / 1 em ambos | 0 / 1 / 1 → 0 / 1 / 1 | 6.236 → 1.184 B | 1.011 → 1.011 B | 24,68 → 25,04 ms |
| Rolagem manual, jogador | 1 / 1 em ambos | 0 / 2 / 1 → 0 / 2 / 1 | 1.000 → 1.000 B | 709 → 709 B | 90,85 → 50,36 ms |
| Dano crítico, jogador | 1 / 1 em ambos | 0 / 2 / 1 → 0 / 2 / 1 | 7.628 → 7.615 B | 1.391 → 1.391 B | 93,41 → 62,10 ms |
| Início de combate de 16 participantes, mestre | 1 / 1 em ambos | 0 / 2 / 1 → 0 / 2 / 1 | 44.674 → 36.224 B | 77 → 77 B | 333,42 → 255,02 ms |

A rodada de PV nas seis contas eliminou **12 chamadas internas**. O JSON de ida subiu de 2.022 para 2.634 B ao enviar a identificação do contexto. A soma ida e volta caiu de **7.410 para 7.326 B**. PE e SAN tiveram a mesma redução líquida de 84 B por rodada. As três ações preservaram 1 invocação por interação e 1 autorização Auth por cliente. O ensaio comprova ganho de operações e de corpo, com latência de recursos semelhante e variável na fixture.

O reenvio de perícia poupou **5.052 B** de corpo interno e manteve os mesmos 241 B no envio. O início de combate poupou **8.450 B**, com 4.359 B de envio interno nos dois casos. A redução no corpo do equipamento é medida diretamente na projeção SQL abaixo. Os corpos do navegador preservaram o contrato anterior.

### Evidência no PostgreSQL

| Trecho | SQL de topo ou linhas antes → depois | Scans antes → depois | Escritas e resultado |
| --- | --- | ---: | --- |
| Contexto de recurso pessoal, jogador | 3 → 1 comando. 3 → 1 linha SQL, com a coleção embarcada | 3 → 3 | Leitura. A RPC de escrita mantém seu histórico e suas revisões |
| Contexto de recurso de NPC de campanha, mestre | 4 → 1 comando. 4 → 1 linha SQL | 4 → 4 | Leitura. Uma confirmação de recurso mantém 1 inserção e 1 atualização no cenário medido |
| Reenvio de perícia | 1 → 1 comando. JSON SQL 6.171 → 1.119 B | 5 → 2 | Zero escritas e zero mutações publicadas em ambos |
| Reconhecimento de comando de equipamento, jogador | 1 → 1 linha. JSON SQL 519 → 85 B | 1 → 1 | Zero escritas na consulta |
| Contexto do início de combate | 1 → 1 RPC. JSON SQL 44.532 → 36.082 B | 60 → 60 | 1 reserva e nenhum resultado de iniciativa calculado no SQL |
| Confirmação do início de combate | 1 → 1 RPC, com validação e atualização de iniciativas agrupadas no interior | 332 → 322 | 23 inserções, 15 atualizações, 1 exclusão e 24 mutações em tabelas publicadas nos dois casos |

As 16 fichas de combate mantiveram resultados idênticos com dados determinísticos. A fixture atual tem oito NPCs, três participações de criaturas e cinco jogadores. Duas participações compartilham a mesma ficha de criatura. Ela mede o recorte misto a partir dos mesmos dados nos dois braços. Os 44.877 B do contexto da V3 pertencem à fixture anterior, só com NPCs entre as iniciativas automáticas. O comando de confirmação local mediu 194,56 → 157,80 ms numa passagem. A primeira tentativa de agrupar sem materializar separadamente participantes e submissões passou a 482 scans. Esse plano foi descartado.

`EXPLAIN ANALYZE` com buffers mostrou os índices existentes `instances_character_idx` e `instances_campaign_character_idx` nos recortes de inventário. Cada consulta usou dois blocos já em cache na fixture. A amostra favorece manter os índices e evitar custo adicional de escrita e armazenamento. Os planos e contadores completos estão na linha de base. Scans incluem acessos internos e não são contadores HTTP.

### Operações conservadas e autorização

- A Fase 1 mantém a edição exclusiva de título em uma mutação, ante 37 no cenário original. Composição real, ordenação, IDs e vínculos mantêm a transação existente. O lote desta fase agrupa iniciativas no início e preserva a quantidade de escritas exigidas pela mecânica. Participações de jogador, ordem, avanços disponíveis, estados de token e condições continuam nos caminhos atuais.
- Suprimir a escrita de ficha em um recurso saturado exigiria conciliar o histórico com clientes antigos que aguardam a próxima revisão e podem reler a ficha. O código preserva as escritas transacionais para evitar custo adicional na reconciliação e manter compatibilidade. Equipamento, dano, cura, inventário, munição, autosave e estados de combate foram exercitados pelas suítes aplicáveis. A economia de consultas de recurso mantém a autorização transacional e a checagem de revisão após alteração de inventário.
- A verificação de conta mantém **60 s como limite nominal do intervalo de sondagem em aba ativa**, acrescido do tempo da leitura. Throttling, navegação suspensa ou falta de conexão afetam a detecção visual. Foco e retomada online mantêm a verificação adicional e compartilham somente uma operação ainda em voo, na mesma credencial válida. O servidor continua avaliando autorização nas operações protegidas. Em quatro horas, o modelo de seis abas continua em **1.440 GETs**. Cache concluído, troca entre abas e só eventos foram avaliados como alternativas sem prova de equivalência em bloqueio, alteração de papel, logout, expiração e perda de eventos.
- As RPCs da fase mantêm execução de contexto restrita a `service_role`. A nova RPC usa `SECURITY INVOKER`. O início mantém o `SECURITY DEFINER` e os grants existentes, com autorização explícita, locks e revisão. Os testes cobrem revogação, conflito de revisão, reserva concorrente, hash de inventário alterado, negação ao jogador, reenvio e operação já expirada.
- Os controles de mídia e cache das fases anteriores permanecem aplicáveis. O benchmark separa mutações em tabelas publicadas de entregas Realtime. As 24 mutações publicadas do início permaneceram iguais. As entregas e os bytes WebSocket hospedados não foram medidos nesta fase. O teste existente de histórico continua cobrindo consumo de rolagem sem refetch extra.

### Migração, ordem e rollback

A fase prepara [20261210122000_low_egress_edge_context.sql](../../supabase/migrations/20261210122000_low_egress_edge_context.sql). Em uma publicação futura e autorizada, conferir o histórico do ambiente e aplicar primeiro as dependências em ordem. Entre as migrações deste programa, a de título da Fase 1, `20261210121000_encounter_title_only_update.sql`, precede a da Fase 4. Em seguida, publicar **somente `game-action`** para ativar a nova RPC de leitura e a projeção de reenvio de equipamento. A função `dice-roll` usa as assinaturas já existentes e recebe a melhoria via PostgreSQL. O código Edge correspondente ao commit de referência `e7de81a` é compatível com a ordem de aplicação. O frontend pode continuar com a mesma versão durante a migração. Validar antes de promover o frontend da versão consolidada.

O ponto local de restauração é **`mesa-low-egress-fase4-base` em `41846fb`**. Em rollback futuro, restaurar primeiro o artefato anterior de `game-action` e validar a operação de recurso. Em seguida, aplicar como migração compensatória o [SQL de rollback da Fase 4](../../supabase/rollbacks/20261210122000_low_egress_edge_context.sql). O script restaura as três RPCs anteriores e remove a leitura nova, que a Edge restaurada já deixou de chamar. A migração de título permanece ativa nesse rollback. O teste em PGlite executou a compensação e checou leitura de rolagem persistida e estado de combate. Nenhum serviço remoto foi publicado ou migrado nesta fase.

```powershell
git show --no-patch --oneline mesa-low-egress-fase4-base
git worktree add --detach ../MESA-fase4-rollback mesa-low-egress-fase4-base
```

### Impacto de recursos, cobertura e arquivos

Foram acrescentadas **105 linhas** com comparações e SQL de **11 cenários**. A cobertura inclui PV, PE, SAN, perícia, reenvio, manual, ataque, crítico, início de combate e tentativas recusadas ou repetidas. A [matriz](../performance/ACTION_NETWORK_COSTS.csv) e a [linha de base](../performance/NETWORK_BASELINE.json) preservam os registros das três fases anteriores. Os ganhos observados são menos viagens de leitura, menos scans no contexto ou confirmação e respostas internas menores. Não há redução medida de escritas duráveis ou de Egress faturado. A fase aplica MESA-E04, E06, E13, E21, E23, E24, E25, E27 e E30.

- Implementação. [Game action](../../supabase/functions/game-action/handler.js), [equipamento](../../supabase/functions/game-action/equipment.js), [migração](../../supabase/migrations/20261210122000_low_egress_edge_context.sql) e [rollback SQL](../../supabase/rollbacks/20261210122000_low_egress_edge_context.sql).
- Evidência e testes. [Benchmark](../../scripts/bench-low-egress-phase4.mjs), [cenários SQL](../../scripts/lib/phase4-sql.mjs), [fixture SQL](../../scripts/lib/action-audit-sql.mjs), [fixture HTTP](../../scripts/lib/action-audit-fixture.mjs), [contrato V3](../../scripts/bench-action-costs.mjs), [benchmark anterior de recursos](../../scripts/bench-resource-path.mjs), [regressão local da Fase 4](../../tests/low-egress-phase4-db.test.mjs), [cadeia](../../tests/migration25-chain.test.mjs), [game-action](../../tests/game-action.test.mjs), [equipamentos](../../tests/equipment-customization-db.test.mjs) e [efeitos passivos](../../tests/passive-effects.test.mjs).
- Metas. [Orçamentos](../performance/NETWORK_BUDGETS.md) e [backlog](../performance/OPTIMIZATION_BACKLOG.md).

`npm test` aprovou **395 testes**. `npm run build` e `git diff --check` passaram. O benchmark da Fase 4 executou antes e depois e o contrato V3 conferiu 138 cenários. A matriz conserva 422 linhas históricas, 30 da Fase 1, 128 da Fase 2 e 72 da Fase 3.

```powershell
node scripts/bench-low-egress-phase4.mjs
node scripts/bench-action-costs.mjs --check
npm test
npm run build
git diff --check
```

## Fase 5 — Consolidação do benchmark e preparação de publicação

A cobertura passou de 67 para **71 ações distintas medidas** dentre 279 em 12 módulos. Foram consolidados **331 cenários distintos**, com 201 ações somente por código e 7 indisponíveis. As 12 linhas novas da matriz registram os replays A–D e as quatro passagens de cache de mapa. O JSON preserva as amostras originais e inclui frequências, referências, escopos, cobertura e projeções em `phase5Consolidation`.

As parcelas de corpos HTTP mais frames locais foram **538.104 → 434.063 B** na investigação, **522.702 → 366.280 B** no combate e **1.316.137 → 1.188.243 B** na sessão intensa. A reabertura sintética nos mesmos seis perfis transferiu **6.984.600 B** de mapas com persistência desligada e **0 B** ligada, com a mesma autorização e verificação de versão. O benchmark histórico de mídia, 93,21 → 9,40 MB a frio com as otimizações A/B, mantém seu roteiro e escopo próprios. O resultado consolidado inclui a projeção mensal e explicita as parcelas sem atribuição ao Egress faturado.

As duas migrações e as duas compensações foram exercitadas em ordem sobre o mesmo banco PGlite. A referência `e7de81a` continuou compatível no caminho de recurso e de rolagem durante a transição. O teste reproduziu as escritas de recurso saturado em 0 → 0, registradas como MESA-E10 no backlog. Com **396 testes aprovados**, build e `git diff --check` aprovados, o candidato está pronto para começar a homologação. Produção permanece no deploy de referência. A flag de cache persistente deve seguir desligada para domingo. [Relatório final e runbook](RELATORIO_FINAL_MESA_LOW_EGRESS.md) · [Orçamentos](../performance/NETWORK_BUDGETS.md) · [Backlog](../performance/OPTIMIZATION_BACKLOG.md)

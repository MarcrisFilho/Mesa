# MESA LOW EGRESS — Validação consolidada e preparação de publicação

**03/12/2026 · Fase 5 · Próxima sessão em 06/12/2026**

## 1. Situação da versão

O candidato está **pronto para iniciar homologação**. A verificação local cobriu os contratos de rede das quatro fases e a sequência de atualização e rollback sobre o mesmo banco de teste. A homologação no Preview ainda depende de mestre e jogador, desktop e celular, validação cruzada das permissões e saldo atualizado. Produção permanece na referência `e7de81a` com `VITE_PERSIST_PRIVATE_IMAGES=false`. A Fase 5 usou zero Egress do projeto e não publicou serviços, frontend ou migrações.

As imagens baixadas no roteiro de referência passaram de **93,21 MB a 9,40 MB** com cache binário em memória e arquivos otimizados, uma economia de **89,9%**. Em uma segunda visita equivalente com persistência habilitada no ensaio da Fase C, foram **2,41 MB de imagens** e nenhum download de mapa. Nas novas comparações das Fases 1 a 4, o replay com seis contas reduziu os corpos HTTP mais os frames observados em **19,3% na investigação, 29,9% no combate e 9,7% na sessão intensa**, antes de contabilizar mídia. A economia de rede da reabertura quente vem principalmente dos mapas.

## 2. Arquitetura atual

React/Vite serve a interface na Vercel. Supabase mantém Auth, PostgREST/RPC, PostgreSQL com RLS, Realtime, Storage privado e Edge Functions. TanStack Query concentra consultas e invalidação por identidade de acesso. Mídia privada tem projeções de metadados, URLs assinadas, deduplicação binária, `Blob` e Object URLs. IndexedDB permanece opcional e limitado a mapas integrais de cenas compartilhadas com a campanha. Rolagens, alterações de recursos e início de combate continuam validados no servidor. [Política permanente](../performance/MESA_LOW_EGRESS.md) · [Checklist](../performance/OPTIMIZATION_CHECKLIST.md)

## 3. Histórico e pontos de referência

| Referência | Evidência ou função |
| --- | --- |
| Original, antes do cache binário e da otimização de imagens | Controle da V2 com 93.207.918 B de imagens |
| Cache em memória, Fase A de mídia | Mesmo roteiro com 43.259.562 B |
| Otimização dos arquivos, Fase B de mídia, `6ab590c` | Mesmo roteiro com 9.398.820 B e 14 assets otimizados em produção |
| Fase C de mídia, `4f79692` | Implementação de persistência autorizada. Roteiro equivalente após aquecimento e teste isolado de reabertura |
| Produção, `e7de81a` | Conteúdo homologado no Preview. Flag desligada. O proprietário verificou mestre e jogador e o domínio oficial foi verificado na publicação de 02/12 |
| Fases 1 a 4 da auditoria V3 | Bases Git `67fafd9`, `b5979b6`, `1edb9c0`, `41846fb` e estado consolidado de aplicação `22fc738` |
| Versão final sem e com persistência | Mesmo código, com o valor da flag definido no build. Comparativo local controlado no cenário D |

`mesa-low-egress-fase5-base` fixa o estado recebido. `mesa-low-egress-fase5-candidato` fixa a entrega validada. `e7de81a` é o ponto de retorno do ambiente oficial. `cf447a6` é um ponto histórico anterior à publicação das otimizações de mídia. [Relatório V2](RELATORIO_EGRESS_MESA_V2.md) · [Relatório V3](RELATORIO_CONSUMO_MESA_V3.md)

## 4. Resultados de imagens

| Roteiro V2 com seis contas | Imagens, B | Downloads com corpo | Assinaturas | Downloads redundantes |
| --- | ---: | ---: | ---: | ---: |
| Original | 93.207.918 | 174 | 175 | 84 |
| Fase A | 43.259.562 | 48 | 48 | 0 |
| Fase B, persistência desligada | 9.398.820 | 24 | 24 | 0 |
| Fase C, primeira sessão | 9.398.820 | 24 | 24 | 0 |
| Fase C, segunda sessão em perfil aquecido | 2.414.220 | 12 | 12 | 0 |

A Fase A reduziu imagens em 53,6% sobre o original. A Fase B reduziu mais 78,3% sobre a Fase A. A segunda sessão da Fase C economizou 74,3% sobre os 9,40 MB a frio, com 12 leituras persistentes e 36 em memória. A V2 registrou 12,08 MB de corpos medidos na primeira sessão, 5,09 MB na segunda e 741.510 B na reentrada isolada, com zero bytes de imagem após F5 ou reabertura. Esses totais históricos incluem outros corpos do ensaio e ficam fora da soma das sessões V3. O proprietário também registrou **um** download integral de cerca de **626 KB** do Bar Bode Rouco por conta, em mestre e jogador, mesmo após repetidas entradas e mais de cinco minutos. Os demais requests ficaram perto de 1,1 KB. [Registros de mídia e homologação](RELATORIO_EGRESS_MESA_V2.md)

## 5. Fase 1 — Autosave, conta e escrita de título

Rascunho de volta ao estado confirmado passou de 1 PATCH e 2 atualizações SQL para zero. Uma edição efetiva manteve 1 PATCH, com resposta de 748 → 641 B e zero GET de confirmação. Validação da conta passou de 161 → 134 B por resposta. Foco e polling simultâneos passaram de 2 → 1 GET. Editar só o título dos 16 participantes manteve 1 RPC, com **37 → 1 mutação de linha** e **221 → 37 scans**. Mudança real da composição preservou as 37 mutações e passou de 221 → 224 scans pela nova comparação inicial. [Amostras da Fase 1](RELATORIO_CONSUMO_MESA_V3.md#fase-1--correção-de-desperdícios-comprovados)

## 6. Fase 2 — Consultas, cache e payloads

Na subaba Meus Itens, seis contas passaram de **6 → 0 GETs do catálogo**. Quando as seis abriram o catálogo frio, a transferência no loopback foi **101.412 → 100.038 B**. Lista de criaturas com segredos fechados passou de **9 → 3 GETs**, **76.725 → 3.496 B de JSON decodificado** e **6.139 → 1.477 B** de transferência local. Navegar do Tabletop aos NPCs e voltar passou de **3 → 2 GETs**, com o lote Base64 de mídia preservado. Catálogo frio de um mestre teve variação de latência de 18,39 → 26,38 ms, com uma única consulta e corpo menor. A evidência local não estabelece regressão hospedada. [Amostras da Fase 2](RELATORIO_CONSUMO_MESA_V3.md#fase-2--consultas-cache-e-payloads)

## 7. Fase 3 — Realtime, revalidações e repouso

Cena com aviso tardio passou de **19 → 13 GETs** e **48.386 → 45.613 B** de resposta com seis contas. Foram preservadas as 13 entregas e os 6.093 B de frames do replay. Atualização visual de token passou de **2 → 1 HTTP** e **7.505 → 412 B** de resposta, com seis entregas e os mesmos 3.234 B de frames. Gatilhos concorrentes de limpeza passaram a compartilhar listagem e edição de cena sem retirada de mídia não abre essa consulta. A recuperação após aviso incompleto, reconexão ou mudança de campanha conserva leituras. [Amostras da Fase 3](RELATORIO_CONSUMO_MESA_V3.md#fase-3--realtime-revalidações-e-atividades-em-repouso)

## 8. Fase 4 — Edge Functions e PostgreSQL

Em PV, PE ou SAN de uma ficha própria, o caminho interno passou de **5 → 3 operações por conta**, incluindo Auth. Para seis contas, **30 → 18**. Uma RPC adicional substitui três leituras REST por conta. No ensaio de PV em seis contas, resposta interna de 5.388 → 4.692 B e envio de 2.022 → 2.634 B deram **7.410 → 7.326 B** nos dois sentidos. A confirmação do navegador permaneceu em 618 B. Reenvio de perícia reduziu a resposta interna de 6.236 → 1.184 B, com zero escritas. Contexto SQL de início de combate passou de **44.532 → 36.082 B**, e a confirmação de **332 → 322 scans**, com as mesmas 39 mutações e 24 mudanças em tabelas publicadas. Os ensaios isolados de recursos registraram aumento em algumas latências locais, como SAN com seis contas, 18,66 → 24,23 ms. A homologação deve avaliar resposta percebida e conflitos. [Amostras da Fase 4](RELATORIO_CONSUMO_MESA_V3.md#fase-4--edge-functions-e-postgresql)

## 9. Benchmark consolidado de sessões

`node scripts/bench-low-egress-phase5.mjs` executa o replay de evidências V3/Fases 1–4 usando as mesmas frequências nos dois braços. Cada cenário representa quatro horas virtuais com um mestre e cinco jogadores. As interações são ponderadas a partir de amostras locais de HTTP, PGlite e WebSocket. A trilha de mídia executa o pool real com dois corpos sintéticos. Os vetores e frequências, por fonte, cenário e papel, estão em `phase5Consolidation.sessions`. A execução preserva as evidências, e `--record` atualiza exclusivamente a seção e as linhas novas da Fase 5. [Linha de base](../performance/NETWORK_BASELINE.json) · [Matriz de ações](../performance/ACTION_NETWORK_COSTS.csv)

| Sessão | Frequências e recortes escolhidos |
| --- | --- |
| A · Investigação | 6 logins e fichas frias, 18 remontagens de ficha, 33 perícias, 57 movimentos, 3 trocas de cena, 4 revelações e 12 leituras de pista por destinatário, catálogo, inventário e trajeto Tabletop/NPC |
| B · Combate | 16 participantes em duas equipes, uma abertura coletiva, 1 início e 1 encerramento, um lote de 5 iniciativas e uma ordenação, 105 rolagens manuais, 48 ataques, 24 danos críticos, 136 alterações de recursos, 78 movimentos, 8 estados visuais e 4 ações de ocultar/revelar status |
| C · Intensa | 165 perícias, 130 movimentos, 10 trocas de cena e duas recuperações de seis contas, 12 F5 por cache reinicializado, 35 autosaves efetivos, 12 retornos do rascunho ao estado salvo, 16 mudanças de inventário e 17 criações/edições de pistas e NPCs |
| D · Segunda sessão | Reinício do pool nos mesmos seis perfis, 2 mapas preservados por perfil, nova autorização e versão, duas passagens pelos mapas e dois consumidores concorrentes por leitura. A trilha de dados inclui aberturas frias após reinício, remontagens quentes e recuperação |

Foi previsto um refresh SDK por conta. A e C também incluem login e o preflight isolado. Conversas com NPCs são interpretação e a navegação associada foi medida. Rodadas, passagem de turno, rituais, condições, ficha flutuante, ocultação de identidade, foco, uploads e detalhes da ordem temporal têm lacunas de medição. Os rituais e a experiência de rodadas fazem parte da homologação manual. As quatro horas descrevem a frequência do modelo. A coleta integrada ponta a ponta em navegador, Gateway, banco e Realtime hospedado permanece pendente.

## 10. Consumo observável por sessão

Os três primeiros quadros incluem as atividades selecionadas. Repouso e mídia têm parcelas próprias. **HTTP** inclui Edge, Auth, REST, RPC e preflights da amostra. **WS** mede os frames de dados no loopback da Fase 3. O JSON injetado no V3 tem contagem própria. Corpos HTTP e frames são somados uma vez como total observável misto. Essa soma é uma aproximação contábil local. Os bytes na rede inteira e Egress faturado estão indisponíveis.

| Sessão | HTTP | REST / RPC | Edge / Auth | Corpos HTTP enviados / recebidos, B | WS, B | Total observável misto, B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A antes → depois | 214 → 201 | 106 / 57 → 93 / 57 | 39 / 6 | 14.001 / 505.824 → 14.001 / 401.783 | 18.279 | 538.104 → **434.063** |
| B antes → depois | 451 → 437 | 47 / 84 → 33 / 84 | 314 / 6 | 62.631 / 428.106 → 62.631 / 271.684 | 31.965 | 522.702 → **366.280** |
| C antes → depois | 797 → 759 | 310 / 130 → 272 / 130 | 345 / 6 | 100.440 / 1.154.767 → 94.032 / 1.033.281 | 60.930 | 1.316.137 → **1.188.243** |
| D antes → depois, trilha de dados | 157 | 61 / 57 | 33 / 6 | 13.593 / 186.364 | 12.186 | **212.143** nos dois braços |

| Sessão | JSON HTTP decodificado, B | Transferência HTTP gzip da Fase 2, subconjunto, B | Média ponderada das amostras de latência, ms | Releituras de cena repetidas |
| --- | ---: | ---: | ---: | ---: |
| A | 1.184.454 → 737.524 | 280.238 → 176.887 | 14,10 → 9,16 | 6 → 0 |
| B | 754.100 → 272.202 | 101.412 → 0 | 24,23 → 14,08 | 0 |
| C | 1.861.075 → 1.395.397 | 357.652 → 253.736 | 21,95 → 14,92 | 18 → 0 |
| D | 186.364 | Indisponível nessa trilha | 14,05 → 9,25 | 0 |

No cenário B, zero gzip do catálogo mede a ausência da consulta na parcela da Fase 2 com catálogo fechado. O JSON decodificado já está representado por corpos HTTP quando aplicável. A coluna gzip é um subconjunto do benchmark de consultas e soma zero ao total misto. A latência reúne amostras de naturezas diferentes, inclusive respostas sem chamadas. Seu uso é descritivo. No baseline A–C a trilha de mídia V2 sem persistência empresta 9,40 MB, 24 downloads, 24 assinaturas e zero corpos repetidos por passagem padrão. As duas mídias do cenário D são medidas separadamente abaixo.

## 11. Repouso

| Janela virtual | GET de conta por aba | GET em seis abas | Resposta HTTP das seis abas | Heartbeats previstos com seis sockets |
| --- | ---: | ---: | ---: | ---: |
| 5 min | 5 | 30 | 4.020 B | 72 |
| 30 min | 30 | 180 | 24.120 B | 432 |
| 60 min | 60 | 360 | 48.240 B | 864 |
| 4 h | 240 | 1.440 | 192.960 B | 3.456 |

As contas estabilizadas conservam o GET por minuto para revogação. O envelope usa o intervalo padrão de 25 s de heartbeat por socket conectado. Contabiliza tentativas previstas, com bytes de heartbeat/handshake, throttling e refresh adicional indisponíveis. A projeção mensal adiciona a janela integral de conta por prudência. Gatilhos simultâneos na mesma credencial podem reduzir o total observado.

## 12. Consumo mensal estimado

Valores em MB decimais para seis contas. Cada sessão usa quatro horas. Para o sentido provedor → cliente, somam-se mídia V2, respostas selecionadas, frames de dados e a janela estabilizada de conta. O cenário conservador faz duas passagens frias de mídia no mesmo envelope intensivo. O intermediário alterna investigação e combate com cache de mídia frio entre sessões e memória dentro da sessão. O otimista usa uma investigação fria seguida de sessões quentes com persistência elegível. É um cenário condicional, com a flag de produção ainda desligada.

| Sessões / horas | Otimista | Intermediário | Conservador |
| --- | ---: | ---: | ---: |
| 4 / 16 h | 18,43 | 39,81 | 80,34 |
| 8 / 32 h | 29,65 | 79,63 | 160,68 |
| 12 / 48 h | 40,87 | 119,44 | 241,02 |
| 16 / 64 h | 52,10 | 159,26 | 321,36 |

| Com 16 sessões, MB | Storage, binários | Database, corpos observados | Realtime, frames locais | Auth, corpos observados | Edge, respostas ao cliente |
| --- | ---: | ---: | ---: | ---: | ---: |
| Otimista | 45,61 | 5,75 | 0,20 | 0,02 | 0,51 |
| Intermediário | 150,38 | 6,75 | 0,40 | 0,02 | 1,70 |
| Conservador | 300,76 | 16,79 | 0,97 | 0,02 | 2,81 |

Metadados Storage e respostas de assinatura sem corpo medido ficam fora do quadro. Cached Egress do Supabase depende de cache hit do provedor e ficou indisponível. Os hits em IndexedDB e em memória evitam o corpo na origem. O bundle de 46 arquivos HTML/JS/CSS com a flag desligada mediu 1.668.954 B brutos e 457.684 B em gzip. Se seis perfis baixassem todo esse conjunto a frio em cada uma das 16 sessões, a parcela estática seria 43,94 MB em gzip. A rota usada, outros estáticos, compressão, cache de CDN, cabeçalhos e requisições faturadas pela Vercel exigem painel próprio.

Desenvolvimento e testes locais nesta etapa usaram 0 MB remotos. Para desenvolvimento hospedado, homologação, manutenção em outras janelas e novos uploads, a frequência e o custo ainda não foram medidos. Upload é entrada. Sua leitura posterior e o armazenamento de novas versões têm custos próprios. Uma homologação avulsa pode reservar até 40 MB conforme o último orçamento estabelecido, descontados uma única vez no mês em que ocorrer. A soma conservadora mais essa reserva ficaria em 361,36 MB para as parcelas quantificadas.

A meta de **menos de 1 GB/mês** é plausível para a mesa de seis pessoas no modelo. No cenário conservador de 16 sessões sobram 678,64 MB até a meta e 4,68 GB perante uma franquia hipotética totalmente disponível de 5 GB sem cache. O plano Free documenta 5 GB de Egress sem cache e 5 GB com cache por organização. Vercel Hobby documenta 100 GB de Fast Data Transfer, 10 GB de Fast Origin Transfer e 1 milhão de Edge Requests. A margem real varia com todos os projetos e usos. A última captura histórica do Supabase, enviada em 02/12 para o ciclo 06/11 a 06/12, mostrou 4,56 GB sem cache e 0,11 GB com cache, cerca de 440 MB e 4,89 GB de saldo. O saldo atual está indisponível nesta rodada. [Egress Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/egress) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)

## 13. Requisições por ação

Por ação, a matriz registra módulo, cenário, papel, contagem por método, status, fontes de custo e as linhas comparativas das fases. Os ganhos mais frequentes são zero PATCH de autosave sem alteração, zero GET de catálogo quando fechado, zero leitura repetida de cena já vista e uma confirmação de edição visual sem buscar a lista inteira. O orçamento de validação da conta segue sendo 1 GET de 134 B por ciclo. [Matriz completa](../performance/ACTION_NETWORK_COSTS.csv) · [Orçamentos técnicos](../performance/NETWORK_BUDGETS.md)

## 14. Operações SQL

Leituras e escritas são comandos de topo observáveis na amostra SQL. Escrita conta no grupo quando houve efeito registrado, mesmo que a RPC faça leituras internas. Total de scans disponível apenas nas amostras PGlite com contadores de tabela. O volume observado por ação não cobre comandos internos do Supabase hospedado.

| Sessão | Leituras SQL | Escritas SQL | Linhas modificadas | Scans |
| --- | ---: | ---: | ---: | ---: |
| A | 32 → 25 | 49 → 49 | 102 → 102 | 1.196 → 1.196 |
| B | 458 → 136 | 206 → 206 | 581 → 581 | 4.925 → 4.915 |
| C | 599 → 194 | 329 → 317 | 801 → 741 | 6.625 → 6.333 |
| D | 0 nas amostras de escrita ponderadas | 45 → 45 | 90 → 90 | 1.080 → 1.080 |

Os scans de D medem o caminho com movimentação de token. C inclui o título de 16 participantes e as 12 edições neutras que deixam de escrever. Os 60 efeitos de linha se decompõem em 36 do título e 24 dos autosaves.

## 15. Realtime

| Sessão | Inscrições observadas | Entregas de dados no loopback | Frames de dados, B | Eventos injetados V3, entregas / B de JSON |
| --- | ---: | ---: | ---: | ---: |
| A | 24 | 39 | 18.279 | 120 / 45.600 |
| B | 60 | 61 | 31.965 | 240 / 91.200 |
| C | 78 | 130 | 60.930 | 240 / 91.200 |
| D | 18 | 26 | 12.186 | 120 / 45.600 |

As contagens dos dois braços foram iguais nas parcelas incluídas. Cada ciclo ponderado conserva seu join quando necessário. Inscrições representadas no replay incluem as de histórico e cenas exercitadas. Os eventos injetados ficam fora dos frames. A bancada PGlite observa alterações publicadas. Entrega hospedada, heartbeat completo e possíveis reenvios aguardam medição autorizada.

## 16. Edge Functions

| Sessão | REST / RPC / Auth internos | Respostas internas observadas, B |
| --- | ---: | ---: |
| A | 6 / 84 / 39 → 6 / 84 / 39 | 180.474 → 180.149 |
| B | 408 / 492 / 314 → 0 / 628 / 314 | 816.352 → 791.190 |
| C | 528 / 522 / 345 → 6 / 696 / 345 | 1.033.222 → 1.011.478 |
| D | 0 / 66 / 33 nos dois braços | 178.440 → 178.115 |

Comparações internas ficam no componente que as mediu. Sem preços ou equivalência presumida entre saída da Edge, PostgREST e Auth. A única republicação futura é `game-action`. A interface de `dice-roll` é a que já está publicada e as melhorias de contexto e iniciativa vêm da migração da Fase 4.

## 17. Cache persistente

| Cenário D, dois mapas e seis perfis | Corpos de mapa / bytes | Assinaturas | Hits memória / persistentes | Autorizações / metadados |
| --- | ---: | ---: | ---: | ---: |
| Desligado, primeira sessão | 12 / 6.984.600 | 12 | 12 / 0 | 24 / 24 |
| Ligado, primeira sessão | 12 / 6.984.600 | 12 | 12 / 0 | 24 / 24 |
| Desligado, reabertura | 12 / 6.984.600 | 12 | 12 / 0 | 24 / 24 |
| Ligado, reabertura | 0 / 0 | 0 | 12 / 12 | 24 / 24 |

Na reabertura, as parcelas observadas de dados com corpo enviado/recebido, frames e mapas do D somaram **7.196.743 B com a persistência desligada** e **212.143 B ligada**. As 24 autorizações e 24 verificações de versão de cada braço são chamadas do adaptador sintético. Seus bytes e demais imagens não entram nesse comparativo. As duas variantes criam Object URLs. Cada dupla concorrente recebe a mesma URL no pool. O teste isolado no Chromium usa o IndexedDB nativo para versão, TTL/LRU, quota, integridade e invalidação transacional. A bateria do resolvedor cobre negação de acesso, revogação em voo, troca de conta, logout, substituição, falha de rede, limpeza e fallback. As provas históricas de F5 e reabertura e o replay de reinício complementam o teste nativo.

Usuários de abas diferentes conservam escopos separados e a arquitetura revalida o acesso antes de usar o disco. As condições de concorrência dessas abas, reabertura real sustentada, queda de rede e persistência em Android/iOS exigem confirmação manual no Preview. Retratos, tokens, NPCs e pistas ficam fora do IndexedDB de mapas. Mantenha a flag `false` para domingo.

## 18. Cobertura das ações

| Métrica | Total |
| --- | ---: |
| Inventário | 279 ações em 12 módulos |
| Ações distintas com pelo menos uma dimensão medida | **71** de 279, **25,45%**, ante 67 |
| Cenários distintos de medição registrados | **331** |
| Ações somente por código | **201** |
| Ações indisponíveis mesmo após a consolidação | **7** |

A contagem cruza IDs do inventário com amostras e mapeamentos explícitos de equivalência. Um cenário é a chave ação, papel ou população, e condição. Antes/depois, as cinco contas de jogador e as linhas detalhadas de transporte não são novos cenários por si. Há medições parciais de custo para ações contadas como medidas, incluindo repouso, que tem cadência e corpo locais e bytes totais indisponíveis. Custos continuam indisponíveis para ferramentas administrativas, alteração de permissões e consulta de registros da administração, passagem de turno, avanço de rodada, duplicação condicional e PD quando aplicável. IDs, contagens brutas por fonte e regra de seleção permanecem no JSON.

## 19. Conformidade com as 32 regras

Resultado no recorte consolidado. Para as regras cobertas parcialmente, o quadro registra o limite da evidência. [Política MESA LOW EGRESS](../performance/MESA_LOW_EGRESS.md)

| Regra | Classificação | Evidência ou pendência |
| --- | --- | --- |
| MESA-E01 | Atendida | Zero downloads redundantes nos mapas repetidos do roteiro e evidência manual após expiração |
| MESA-E02 | Atendida | Processamento e variantes por categoria, com testes de upload e consistência da referência |
| MESA-E03 | Atendida | Cards com miniaturas, resolutores e controles de carregamento do Tabletop exercitados |
| MESA-E04 | Parcialmente atendida | Conta, elenco e contexto projetados. Consultas amplas remanescentes precisam ser avaliadas por finalidade e frequência |
| MESA-E05 | Parcialmente atendida | Catálogo, seletor e segredos condicionais. O lote inicial de NPCs simples conserva alguns dados de edição após comparação de custo |
| MESA-E06 | Atendida | Deduplicação de conta em voo, consultas compartilhadas e resolução de mídia testadas nos caminhos priorizados |
| MESA-E07 | Atendida | Atualização granular de token confirmado e cena já observada. Recuperação ou revisão ausente recarrega dados autorizados |
| MESA-E08 | Atendida | Invalidação local por chave, usuário e campanha exercitada nos caches de ficha e mídia |
| MESA-E09 | Atendida | Nenhum polling novo. Checagem existente tem finalidade de revogação e mantém 60 s |
| MESA-E10 | Violação comprovada | Perda com PV em zero registra ação e toca a ficha, incrementando a revisão com valor 0 → 0. Compatibilidade da revisão impede supressão simples |
| MESA-E11 | Atendida | RLS e testes de permissões, curso de revelação e projeções de segredos |
| MESA-E12 | Atendida | Cleanup, reabertura e assinaturas compartilhadas testados. Workspaces e duas abas conservam isolamento |
| MESA-E13 | Atendida | Retorno de título mínimo e projeções de confirmação. Mecânicas que precisam de resultado, revisão e histórico conservam esses dados |
| MESA-E14 | Parcialmente atendida | Leituras incrementais onde isoladas. Grandes coleções de catálogo ou elenco continuam em lotes até medir volume representativo |
| MESA-E15 | Parcialmente atendida | Assets públicos pertinentes no bundle. Catálogo oficial permanece consultado sob demanda enquanto distribuição e custo de bundle são avaliados |
| MESA-E16 | Parcialmente atendida | Comparações equivalentes registram elevação de 3 scans na composição e aumento de latência em amostras de checkout de catálogo e recursos. Impacto remoto pendente |
| MESA-E17 | Atendida | Supabase e Vercel existentes. Zero contratos novos |
| MESA-E18 | Não aplicável | A Fase 5 usou instrumentação local e não adicionou telemetria de produto |
| MESA-E19 | Parcialmente atendida | RLS, contratos e domínio estável preservados. Revisão visual do candidato em desktop e mobile ainda pendente |
| MESA-E20 | Não aplicável | A rodada não introduz funcionalidades de rede |
| MESA-E21 | Parcialmente atendida | Projeções e variantes implementadas. Lote de NPCs simples mantém 98.304 B em Base64 na fixture após análise de alternativas |
| MESA-E22 | Atendida | Testes de carga e de sessão restritos à bancada local |
| MESA-E23 | Atendida | Contratos preservados nos 138 cenários determinísticos. Testes de mídia e fase anterior reexecutados |
| MESA-E24 | Atendida | Disco e Blob dependem de autorização/versão atual. Negação e revogação descartam material da conta |
| MESA-E25 | Atendida | Antes/depois por fase, papel e condição documentados. Cenários históricos preservados |
| MESA-E26 | Atendida | Reuso de bytes e revalidação preservam a duração existente das assinaturas |
| MESA-E27 | Atendida | Comandos de jogo e de movimento protegem retry com hash, comando e revisão. Testes de concorrência próprios |
| MESA-E28 | Atendida | React e Tabletop testados com remontagens, alterações mecânicas, deduplicação de slots e retornos equivalentes |
| MESA-E29 | Atendida | Hooks, caches e resolvedores existentes reutilizados. O replay só adiciona instrumentação de teste |
| MESA-E30 | Atendida | Matriz e JSON guardam HTTP, interno, SQL, WS e Egress com escopos distintos |
| MESA-E31 | Atendida | Versionamento, invalidação e rollback por mídia preservados. A Fase 5 não tocou os arquivos em Storage |
| MESA-E32 | Atendida | Sem novos índices, canais, CDN ou expansão de persistência. Alternativas rejeitadas têm comparação em fixture |

## 20. Desperdícios e regressões restantes

Escrita de recurso saturado é a violação reproduzida. O SQL mantém histórico e incrementa revisão até para 0 → 0, exigindo preservar reconhecimento, idempotência e sincronização do cliente anterior antes de eventual mudança. Lotes grandes de NPCs com Base64, distribuição do catálogo, múltiplas abas e a frequência de checagens de conta são recortes para medir com evidência de autorização equivalente. Manter a consulta de conta protege revogação. As Fases 1 e 4 acrescentam uma sequência operacional de duas migrações e uma Edge. O rollback compensa somente funções e preserva dados. Memória em D reteve 6.984.600 B em 12 blobs nos dois braços após uso. Heap/GC reais do navegador, p95 hospedado, CPU e estatísticas completas de PostgreSQL ficaram sem medida. [Backlog priorizado](../performance/OPTIMIZATION_BACKLOG.md)

## 21. Testes

| Verificação | Resultado local |
| --- | --- |
| `npm test` | 396 aprovados, 0 falhas, 0 ignorados |
| `npm run build` | Aprovado com `VITE_PERSIST_PRIVATE_IMAGES=false` |
| `git diff --check` | Aprovado |
| `node --test tests/low-egress-release.test.mjs` | Migrações ordenadas, Edge antiga e atual com dados existentes, permissões e rollback sobre o mesmo banco |
| `node scripts/bench-image-requests.mjs` | 6 → 0 assinaturas redundantes no controle de mídia da reentrada |
| `node scripts/bench-action-costs.mjs --check` | 138 cenários determinísticos conferidos |
| `node scripts/bench-low-egress-phase2.mjs` | Consultas, payload gzip local, cache e papéis conferidos |
| `node scripts/bench-low-egress-phase3.mjs` | Inscrições/cleanup, recuperação, frames locais e SQL em PGlite conferidos |
| `node scripts/bench-low-egress-phase4.mjs` | Comparações Edge/SQL, rolagens, recursos e início de combate conferidas |
| `node scripts/bench-low-egress-phase5.mjs` | Replay A–D, pool real com corpos sintéticos, comparação da flag e projeções regeneráveis |

Os testes permanentes incluem contadores de rede, snapshot comparável de SQL e IndexedDB nativo. A suíte dirigida de mídia e Tabletop passou 33 testes. O teste de transição usa o objeto Git `e7de81a` para carregar o handler histórico. Docker/stack Supabase completo e Deno hospedado estiveram indisponíveis. A migração e a Edge foram exercitadas em PGlite e no handler HTTP local. Não houve falha persistente nas verificações.

## 22. Segurança e integridade

As suítes RLS, contas, equipe, combate, movimento e imagens exercitam escopos de mestre e jogador, ocultação de identidade e de status, tokens secretos, pistas privadas, revogação, troca de conta, logout e acesso a mídia. Bloqueio de revisão, reenvio idempotente, retry de rolagem, rollback transacional, reconciliação de autosave e recuperação de eventos perdidos têm amostras automatizadas. A sequência de release verifica 401 para sessão inválida, 403 para origem/conta sem acesso, grants da nova RPC apenas para `service_role`, campanha/cena privada sob RLS e os resultados de rolagem e recursos durante a troca de SQL e Edge. O teste confirma que grupos, participantes, cartões de combate, fichas, registros de jogo e rolagens criados no banco de teste sobrevivem ao SQL compensatório.

## 23. Limitações

As execuções locais não observam cobrança, uso total por dia, cold start, Gateway, TLS, pacotes de Auth, planos reais, conteúdo fora da fixture ou saúde do ambiente hospedado. A aprovação do Preview anterior de mídia fica preservada como histórica. A Fase 5 ainda precisa de Preview autenticado, saldo atualizado e verificação de ambiente. As ferramentas de navegador do proprietário permanecem manuais. O trabalho local não carregou mídia privada nem gastou Egress da organização Supabase.

## 24. Migrações e ordem real

1. `supabase/migrations/20261210121000_encounter_title_only_update.sql` substitui `save_encounter_v2` preservando a assinatura, revisão, autorização e dados.
2. `supabase/migrations/20261210122000_low_egress_edge_context.sql` cria `load_resource_action_context_v1`, necessária à Edge nova, e substitui as funções de contexto e início de combate com as mesmas assinaturas já usadas pela Edge de rolagem.
3. Republicar `game-action` preservando `verify_jwt=true` e as origens permitidas. O frontend oficial antigo usa a mesma resposta e continua compatível durante a transição.
4. Após homologação aprovada, construir e promover o frontend com persistência desativada.

A ordenação é dada pelos timestamps e pela dependência da Edge nova em `load_resource_action_context_v1`. A Fase 1 é independente da Fase 4 no código. O teste local aplicou ambas e restaurou as funções em ordem inversa. `dice-roll` usa o contrato SQL já publicado. Assets, RLS, grants existentes e outras funções permanecem na configuração atual.

## 25. Publicação futura e homologação manual

**Estado em 04/12/2026.** O frontend `323db68` está em produção com as duas flags de persistência ativas. A Fase C2 passou pelos testes automatizados e foi publicada por autorização explícita com a homologação manual adicional pendente. A origem temporária do Preview foi removida. O deploy anterior, com persistência restrita à Fase C, continua disponível para rollback. [Publicação da Fase C2](#37-publicação-da-fase-c2) · [Deploy de produção](https://vercel.com/marcrisfilhos-projects/mesa/ADC4tTwVQqwGyaMCgUbprQByciQf)

Os comandos seguintes são para uma janela autorizada. Use PowerShell com a CLI Supabase que aceita `--remote=<ref>` e a CLI Vercel autenticadas. `MESA_SUPABASE_REF` é a referência do projeto da etapa em execução. Defina-a primeiro para um Supabase isolado com dados de homologação autorizados, quando disponível no plano atual. Confira a URL pública Supabase das configurações de build de Preview da Vercel. Para produção, troque explicitamente a referência e confira as configurações de Production. Se houver somente o backend oficial, começar com checklist local e usar o backend oficial para o candidato exige aprovação da alteração das duas migrations e da Edge. Não usar o projeto oficial como laboratório por conveniência.

```powershell
git show --no-patch mesa-low-egress-fase5-candidato
git show --no-patch e7de81a
git worktree add --detach ..\MESA-fase5-candidato mesa-low-egress-fase5-candidato
Set-Location ..\MESA-fase5-candidato
supabase migration list --remote=$env:MESA_SUPABASE_REF
supabase db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
```

Compare o histórico local e remoto. No primeiro uso, o dry-run deve listar somente `20261210121000` seguido de `20261210122000`. Se forem encontradas migrations antigas ou adicionais, interrompa e investigue o histórico. Aplique após aprovação, confira os dois registros e teste a versão anterior com consultas e rolagens simples antes de prosseguir. [Supabase CLI](https://supabase.com/docs/reference/cli/introduction)

```powershell
supabase db push --remote=$env:MESA_SUPABASE_REF --skip-vault
supabase migration list --remote=$env:MESA_SUPABASE_REF
supabase functions deploy game-action --remote=$env:MESA_SUPABASE_REF --use-api
npx vercel link
npx vercel deploy --build-env VITE_PERSIST_PRIVATE_IMAGES=false
```

Selecione o projeto `mesa` no link da Vercel e anote a URL imutável Ready. Se o preflight bloquear, copie `location.origin` da aba correta. Em `ALLOWED_ORIGINS` do Supabase, acrescente somente essa origem exata à lista atual, preservando as entradas de produção. Use um arquivo `.env` privado contendo a lista anterior conferida com a configuração atual, separada por vírgulas, e outro com a lista acrescida. Prepare ambos fora do workspace. A atualização do secret segue o procedimento já usado na V2 e dispensa redeploy por origem. Se o valor anterior não estiver disponível por fonte administrativa confiável, peça-o ao proprietário antes de alterar o secret. [Secret de origem e verificação anterior](RELATORIO_EGRESS_MESA_V2.md#publicação-definitiva-e-encerramento)

```powershell
supabase secrets set --remote=$env:MESA_SUPABASE_REF --env-file $env:MESA_PREVIEW_ORIGINS_FILE
```

Antes de começar, abra **Supabase → Usage → All projects**. Anote ciclo, timestamp e Egress sem/com cache. Quinta e sábado foram cancelados. A alocação preventiva dos 420 MB observados é 10 MB para a reconciliação, 40 MB para homologação, 100 MB para a única sessão de 06/12, 150 MB operacionais e 120 MB adicionais. Preserve a reserva de domingo até que o painel confirme a virada da franquia. Se o saldo não sustentar os compromissos, adie a homologação. Faça uma passagem de mestre e jogador em desktop e uma checagem dirigida no mobile, com dados de teste e um só mapa conhecido para validar reuso.

1. Em perfis isolados, faça login e abra a mesma campanha. Compare retratos, miniaturas, capas, alpha, mapas e posição/escala/rotação dos tokens. Confirme os estados Base, Combate e Caído sem placeholders indevidos.
2. Abra ficha normal e flutuante. Consulte inventário, catálogo e ritual. Faça uma edição de rascunho que volta ao valor original e uma mudança real. Verifique um PATCH válido e nenhum PATCH do rascunho equivalente.
3. Em encontro de teste, confira iniciativa, equipe, PV/PE/SAN, rolagens, rodadas, troca de cena e retorno. Observe a propagação mestre → jogador e o caminho recuperação após reconexão. Valide ocultações, status, tokens secretos, pistas privadas e revogação no perfil de jogador.
4. Em DevTools → Network, mantenha **Disable cache desmarcado** e **Preserve log ligado**. Filtre o mapa pelo nome do objeto, confira `Access-Control-Allow-Origin` e o corpo no primeiro download, e confirme `blob:` no elemento ou consumidor correspondente. Saia e volte duas vezes, incluindo uma repetição depois de cinco minutos. Aceite um corpo integral por perfil e versão, com revalidações leves autorizadas. F5 com a flag desligada pode baixar novamente, conforme a política do navegador. Evite capturas com URLs assinadas ou tokens.
5. Em outro build de Preview apenas para cache persistente, se houver janela autorizada, use `npx vercel deploy --build-env VITE_PERSIST_PRIVATE_IMAGES=true`. Faça a mesma passagem curta e confira IndexedDB após F5 e reabertura, metadados e autorização renovados, nenhum novo corpo integral para a mesma versão, troca de conta, logout, revogação, duas abas, limpeza e fallback ante falha de rede/quota. Preserve o build para publicação com `false`.
6. Reprove em caso de falha de login/CORS, ausência de revalidação ou vazamento, perda de atualização, valores divergentes, download redundante com a sessão aberta, degradação visual ou exceder o orçamento. Em falta de tempo para desktop e mobile, mantenha a versão estável.

Somente após aprovação, no projeto de produção e no mesmo Git validado, repita a sequência de migrations/Edge com a referência de produção se ela ainda não foi executada. Na Vercel capture a URL imutável de `e7de81a` pela inspeção do domínio oficial e guarde-a em `MESA_VERCEL_STABLE_DEPLOYMENT`. Construa com Production e `--skip-domain` para evitar alteração antecipada do domínio. Guarde a URL nova em `MESA_VERCEL_CANDIDATE`. Se precisar testar autenticado nessa segunda URL imutável, aplique o mesmo procedimento de autorização exata, em janela autorizada.

```powershell
npx vercel inspect https://mesa-pi-lilac.vercel.app
npx vercel deploy --prod --skip-domain --build-env VITE_PERSIST_PRIVATE_IMAGES=false
npx vercel inspect $env:MESA_VERCEL_CANDIDATE
npx vercel promote $env:MESA_VERCEL_CANDIDATE
npx vercel inspect https://mesa-pi-lilac.vercel.app
supabase secrets set --remote=$env:MESA_SUPABASE_REF --env-file $env:MESA_STABLE_ORIGINS_FILE
```

Confirme versão, domínio, preflight e uma entrada autenticada de cada papel com baixo consumo. Para retirar origens temporárias, monte `MESA_STABLE_ORIGINS_FILE` com a lista atual conferida removendo somente essas origens, incluindo qualquer outra origem legítima adicionada entre os dois atos. Se Preview e candidato usaram projetos diferentes, faça a retirada no projeto de cada origem. Verifique CORS 204 para o domínio autorizado e 403 para o Preview removido no `private-auth`. Os builds CLI dispensam push no Git para a publicação. [Vercel deploy](https://vercel.com/docs/cli/deploy) · [Vercel promote](https://vercel.com/docs/cli/promote)

## 26. Rollback

Para um incidente no frontend, retorne primeiro ao deploy imutável de `e7de81a` e confira o domínio. A flag já é `false` no build de retorno. Em um Preview que usou persistência, prefira a opção de limpar o cache da conta pelo app e o build com `false`. Limpar caches do navegador diretamente só no perfil autorizado e sem expor conteúdo.

```powershell
npx vercel rollback $env:MESA_VERCEL_STABLE_DEPLOYMENT
npx vercel inspect https://mesa-pi-lilac.vercel.app
```

Se o problema está no backend, restaure primeiro a versão antiga da Edge com o código de `e7de81a`. Confirme a referência de produção, a configuração de JWT e o funcionamento da Edge antiga antes de compensar o SQL. A confirmação barata é uma ação de recurso e uma rolagem autorizadas em ficha de teste, seguidas de um retry com o mesmo comando.

```powershell
git worktree add --detach ..\MESA-fase5-estavel e7de81a
Push-Location ..\MESA-fase5-estavel
supabase functions deploy game-action --remote=$env:MESA_SUPABASE_REF --use-api
Pop-Location
```

No worktree candidato, crie migrations compensatórias novas em ordem **Fase 4, depois Fase 1**. Os nomes abaixo são reservados para caso em que `20261210122000` ainda é a última migração no histórico do ambiente. Se houver uma versão posterior, reavalie dependências e escolha duas versões livres e crescentes antes da execução. Quando apenas a primeira fase tiver sido aplicada, use somente a compensação da Fase 1. O SQL restaura as definições antigas e remove a nova RPC da Fase 4 após retirar sua consumidora. Dados e histórico de migrations permanecem preservados.

```powershell
supabase migration list --remote=$env:MESA_SUPABASE_REF
$mesaRollback4 = 'supabase/migrations/20261210123000_restore_low_egress_phase4.sql'
$mesaRollback1 = 'supabase/migrations/20261210124000_restore_encounter_title_phase1.sql'
if ((Test-Path -LiteralPath $mesaRollback4) -or (Test-Path -LiteralPath $mesaRollback1)) { throw 'Os nomes de compensação já estão em uso.' }
Copy-Item -LiteralPath 'supabase/rollbacks/20261210122000_low_egress_edge_context.sql' -Destination $mesaRollback4
Copy-Item -LiteralPath 'supabase/rollbacks/20261210121000_encounter_title_only_update.sql' -Destination $mesaRollback1
supabase db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
```

Após conferir que apenas as duas compensações foram listadas, aplique e valide. Preserve o SQL compensatório e o registro da operação no Git após eventual reversão real, respeitando a estratégia de branches e sem disparar uma publicação automática na janela de incidente. Repita verificação de login, leitura de dados em mestre/jogador, edição de recurso e rolagem sobre registros anteriores e posteriores à migração. Retire apenas as origens temporárias e confirme que a origem oficial continua autorizada. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback) · [Supabase CLI](https://supabase.com/docs/reference/cli/introduction)

```powershell
supabase db push --remote=$env:MESA_SUPABASE_REF --skip-vault
supabase migration list --remote=$env:MESA_SUPABASE_REF
supabase secrets set --remote=$env:MESA_SUPABASE_REF --env-file $env:MESA_STABLE_ORIGINS_FILE
```

## 27. Recomendação para domingo

Homologue primeiro com cache persistente desligado. Publique somente após o proprietário confirmar desktop, mobile, papéis, Realtime, qualidade visual, saldo de Egress e o ponto de rollback hospedado. Se esse período de teste não couber antes de 06/12, use a versão já estável `e7de81a`. A ativação de IndexedDB fica para uma janela própria depois da homologação em celular e de revogação em múltiplas abas.

**Impacto de recursos da Fase 5.** Nenhuma mudança de comportamento de rede da aplicação. Benchmark com dados e loopback locais, documentação operacional, SQL compensatório preparado e teste de transição. Nenhum deploy, chamada administrativa, download privado ou alteração de ambiente remoto nesta etapa.

## 28. Pré-homologação e reconciliação em 03–04/12/2026

`main` e o domínio oficial permanecem na versão estável `e7de81a`, com rollback para o deploy identificado na pré-homologação. O Preview de `15b3044` ficou Ready. A liberação exata de CORS retornou 204 para produção e Preview, manteve 403 para outra origem e fez o `private-auth` alcançar a validação de método via Preview. A alteração preservou as opções de autenticação e a lista anterior de origens. O login real requer os perfis do proprietário. [Deploy estável](https://vercel.com/marcrisfilhos-projects/mesa/CMjGnq4x1ML8SbTvfodDf7mmLVmU) · [Deploy do candidato](https://vercel.com/marcrisfilhos-projects/mesa/3GBnaL3gRDabiRvTjKXdNpqaq22K)

| Egress no ciclo de 06/11 a 06/12, captura de 03/12 | Uso | Margem nominal |
| --- | ---: | ---: |
| Sem cache | 4,58 GB de 5 GB | 420 MB |
| Com cache | 0,11 GB de 5 GB | 4,89 GB |

O histórico inicial registrava quatro versões. A reconstrução local comparou 36 migrações antigas individualmente. Após as aprovações, 31 foram registradas por comprovação, quatro por equivalência e uma por baseline com exceção de retenção. As duas migrações LOW EGRESS foram efetivamente aplicadas depois dessa reconciliação. O histórico tem **42 entradas** e o dry run padrão posterior ficou vazio. O backend preservou os 91 ataques combinados e as cinco referências legadas. [Classificação, recibos e rollback histórico](RELATORIO_RECONCILIACAO_MIGRACOES.md#conclusão-do-histórico-e-do-backend)

## 29. Backend definitivo e roteiro enxuto de homologação

O proprietário autorizou as duas migrações após as verificações de saldo e histórico. A primeira atualizou somente o caminho de título em `save_encounter_v2`. A segunda instalou o contexto autorizado de recurso e atualizou o contexto e início do combate sem quebrar os contratos SQL existentes. `game-action` passou de v10 para v11 com verificação de JWT. `dice-roll` segue v15. O domínio oficial mantém o bundle de `e7de81a`. A persistência continua desligada em produção e a configuração do Preview foi preservada. Valide-a no artefato protegido, com a sessão autorizada da Vercel, antes de homologar. [Preview](https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app/) · [Artefato do candidato](https://vercel.com/marcrisfilhos-projects/mesa/3GBnaL3gRDabiRvTjKXdNpqaq22K)

| Etapa manual | Aceite esperado |
| --- | --- |
| Entrar como mestre e jogador em dois perfis desktop | Login e campanha corretos. Cada perfil vê apenas suas fichas, inventário e informações autorizadas. |
| Editar uma ficha de teste e remontá-la | Autosave sem mudança efetiva não dispara PATCH. Uma edição real sobrevive à remontagem. Inventário e efeitos de equipamento continuam coerentes. |
| Validar PV, PE e SAN com uma alteração reversível de cada recurso | O servidor confirma a mudança, a ficha e o Tabletop convergem e uma tentativa sem autorização é recusada. |
| Abrir um mapa conhecido, mover um token e alternar a cena | O segundo perfil recebe a atualização por Realtime. A reentrada no Tabletop reutiliza o blob em memória na mesma sessão. Em DevTools, preserve a lista de requests e aceite um corpo integral por perfil e versão, com revalidações leves. |
| Abrir e editar um encontro de teste | Editar só o título mantém IDs, participantes, equipes e ordem. Uma mudança intencional de composição funciona. Iniciativa, rolagem, estado dos cartões e ocultação de identidade e status respeitam mestre e jogador. |
| Repetir um percurso curto no celular, nos dois papéis | Login, ficha, mapa, token, combate e atualização do outro perfil funcionam sem regressão visual. |

A homologação continua sob o teto de 40 MB. Use um mapa e fichas de teste, registre bytes de corpos separados da leitura de cobrança e pause se houver duplicação, divergência de permissão ou consumo inesperado. Na captura de 04/12 o saldo era aproximadamente 420 MB sem cache e 4,89 GB com cache. Preserve 150 MB operacionais, 100 MB para domingo e o orçamento de homologação. Nenhum download adicional de mapa foi feito para esta publicação do backend.

Se a Edge precisar de rollback, use o pacote de `e7de81a` preservado no diretório privado da publicação. O comando a seguir é contingência. Em caso de divergência SQL, use a sequência de compensações da seção anterior. A configuração CORS e as referências de mídia ficam intactas.

```powershell
$env:MESA_SUPABASE_REF = 'vksrkkaeeeadhvikohyl'
$mesaRetorno = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/migration-reconciliation-2026-12-04/backend-release-20261204-093426/game-action-rollback-e7de81a'
npx --yes supabase@3.4.0 functions deploy game-action --remote=$env:MESA_SUPABASE_REF --use-api --workdir $mesaRetorno
```

O backend foi validado por testes locais dirigidos, comparação de catálogo, integridade dos dados preservados, preflight e recusa sem JWT. A troca do frontend oficial ainda depende do aceite manual no Preview. [Evidências e recibos](RELATORIO_RECONCILIACAO_MIGRACOES.md#conclusão-do-histórico-e-do-backend)

## 30. Verificação antes da promoção

**Resultado em 04/12/2026.** O proprietário informou que `15b3044` passou na homologação manual com mestre e jogador, em desktop e celular. A verificação adicional solicitada antes da promoção encontrou incompatibilidade funcional na rolagem auxiliar de rituais. A promoção foi interrompida. `/app` continua em HTTP 200 com o bundle de `e7de81a`. A origem do Preview permanece autorizada para o reteste. [Preview de homologação](https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app/) · [Deploy estável](https://vercel.com/marcrisfilhos-projects/mesa/CMjGnq4x1ML8SbTvfodDf7mmLVmU)

O candidato envia `type: 'ritual'`, a versão e a fórmula, de acordo com o fluxo de ficha. A consulta ao ambiente confirmou `dice-roll` v15 com a mesma versão e data de atualização de sua captura arquivada. Esse handler corresponde ao arquivo Git de `9a6d077`. O handler executado localmente com autenticação de fixture recusou com **HTTP 400** tanto um ritual oficial do catálogo quanto uma instância salva na ficha, antes da consulta de contexto e da escrita. O handler de `15b3044` respondeu **HTTP 200** nos mesmos casos em fixture. Os cinco testes dirigidos de rituais passaram, incluindo versões, permissões e idempotência. A diferença já existe no backend compartilhado pelos dois frontends. O SQL da Fase 4 mantém os contratos de persistência, e a aceitação do pedido `ritual` depende do código da Edge. [Componente e pedido](../../src/components/character/CharacterSheet.jsx) · [Handler do candidato](../../supabase/functions/dice-roll/handler.js) · [Testes de rituais](../../tests/ritual-rolls.test.mjs)

**Correção necessária.** Em autorização adicional, republicar somente `dice-roll` a partir de `15b3044`, preservando JWT e origens cadastradas. O ramo já existe nesse commit. Antes da operação, preserve a versão hospedada v15 e prepare o retorno ao pacote correspondente. Após publicar, teste no Preview a rolagem de um ritual de catálogo e de um ritual salvo na ficha. Confirme a recusa de fórmula fora da versão, o bloqueio ao jogador em uma rolagem ocultada pelo mestre e o registro único no histórico. Nenhuma migração é necessária para essa correção. Só retome o plano de promoção após o aceite dirigido.

O domínio oficial continua servindo o artefato estável já verificado com persistência desligada. O build local de `15b3044` com a flag `false` já passou e a configuração do Preview foi preservada. O alias protegido continua exigindo login Vercel para leitura independente da flag no artefato hospedado. Confirme novamente a variável ausente ou `false` no deployment aprovado antes da promoção.

A última captura fornecida em 04/12 informa **4,58 GB de 5 GB sem cache**, **0,11 GB de 5 GB com cache** e zero excedente. A margem estimada permanece **420 MB** e **4,89 GB**, respectivamente. Trata-se da leitura mais recente recebida. Antes de uma próxima janela de publicação, confirme novamente o painel e as reservas de 150 MB operacionais, 100 MB para domingo e 40 MB para homologação. O último dry run padrão do backend ficou vazio. A verificação anterior preservou os 91 ataques combinados e as cinco referências legadas. Nesta etapa houve somente leituras de metadados, uma sondagem do frontend e testes locais, sem downloads de mídia ou alterações remotas.

## 31. Republicação dirigida da dice-roll

Em 04/12/2026, sob autorização específica, publiquei exclusivamente `dice-roll` do candidato `15b3044`. O Supabase confirmou **v16, ACTIVE, verify_jwt=true**. As listas antes e depois mostram as mesmas versões, estados, verificações de JWT e datas de atualização para todas as outras funções, inclusive `game-action` v11. As configurações de CORS e permissões foram preservadas. Nas duas origens autorizadas, o preflight retornou **HTTP 204** com a origem exata. Um POST sem JWT retornou **HTTP 401**.

O handler de rolagens, as dependências compartilhadas, a configuração Supabase e o pedido de ritual enviado pela ficha conferem entre `15b3044` e `e7de81a`. O handler e o entrypoint recuperados da v16 conferem com `15b3044` após normalização de finais de linha. **19 testes dirigidos passaram** com o handler recuperado e fixtures locais. A suíte cobre ritual oficial do catálogo, instância salva na ficha, permissões de mestre e jogador, registro único, perícia, ataque, dano, criaturas e regras de combate. No reteste autenticado, o proprietário confirmou com mestre e jogador as rolagens de ritual do catálogo, ritual salvo na ficha e rolagem comum. Cada resultado apareceu uma vez no histórico. [Preview](https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app/)

A leitura após a publicação confirmou **91 ataques combinados**, **91 proteções contra reenvio** e **cinco referências legadas de mídia**, com os mesmos digests de antes da troca da função. A listagem conferiu as 42 versões remotas com os arquivos locais, sem divergências, após o dry run anterior vazio. A baseline com exceção permanece vigente.

O domínio oficial respondeu **HTTP 200** em `/app`, com o bundle de `e7de81a`. O Preview protegido respondeu **HTTP 302** para autenticação da Vercel. O build local confirma persistência desligada com `VITE_PERSIST_PRIVATE_IMAGES=false`. A captura do painel da Vercel confirma que a variável está limitada ao branch de Preview, com o valor mascarado. Para verificar o build hospedado, abra **Conta → Armazenamento local** no Preview e aguarde o fim da consulta. A caixa **Cache persistente neste dispositivo** deve ficar desmarcada e desabilitada. A CLI aguarda autenticação na Vercel. A origem temporária continua autorizada para concluir a validação. Retire-a após publicar e validar o domínio oficial, preservando as demais origens. [Deploy estável](https://vercel.com/marcrisfilhos-projects/mesa/CMjGnq4x1ML8SbTvfodDf7mmLVmU)

Após o aceite, siga o build de produção sem atribuir o domínio, com a flag definida como `false`, e valide o artefato antes de promover. A promoção direta de um Preview reconstruiria o candidato com as variáveis de produção. [Procedimento de publicação](#25-publicação-futura-e-homologação-manual) · [Promoção na Vercel](https://vercel.com/docs/deployments/promoting-a-deployment)

### Rollback da dice-roll

O pacote privado de `9a6d077` contém configuração, função e dependências. O handler e o entrypoint recuperados da v15 conferem com esse commit. A extração da CLI parou em um import fora da pasta de funções. O rollback usa o código-fonte Git verificado. O SHA-256 do ZIP é `E92555B558B8CB3A57E6AF2740E708EBD3C420C7500E1074B686AD6C6B648BB1`. O recibo `deployment-verified.json`, as listas de versões e a evidência de preservação ficam junto do pacote.

```powershell
$env:MESA_SUPABASE_REF = 'vksrkkaeeeadhvikohyl'
$mesaDiceRollback = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/migration-reconciliation-2026-12-04/backend-release-20261204-093426/dice-roll-release-20261204-122946/dice-roll-rollback-9a6d077'
npx --yes supabase@3.4.0 functions deploy dice-roll --remote=$env:MESA_SUPABASE_REF --use-api --workdir $mesaDiceRollback
npx --yes supabase@3.4.0 functions list --remote=$env:MESA_SUPABASE_REF
```

Confira a revisão ativa com `verify_jwt=true`, o preflight exato e uma rolagem comum autenticada. O rollback retorna ao código da v15, que recusa os dois fluxos auxiliares de rituais. Se a falha estiver restrita ao frontend, restaure o deploy de `e7de81a` mantendo a função v16. [Rollback do frontend](#26-rollback)

**Impacto de recursos.** As sondagens da função retornaram 79 bytes em corpos de resposta, sem transferir mídia. Esse número mede somente os corpos das respostas HTTP desses testes. A captura de 04/12/2026 em **All projects**, no ciclo de **06/11 a 06/12/2026**, mostrou **4,59 GB usados de 5 GB sem cache** e **0,11 GB de 5 GB com cache**, com zero excedente. Restavam aproximadamente **410 MB sem cache** e **4,89 GB com cache**. Após 150 MB de reserva operacional, 100 MB para domingo e 40 MB para homologação, a margem estimada é de **120 MB**.

## 32. Publicação definitiva

Em 04/12/2026, o proprietário confirmou que a caixa **Cache persistente neste dispositivo** estava desmarcada e desabilitada no Preview de `15b3044` e autorizou a promoção. O build partiu do Git `15b30440cdda1e0741cf99cd24ad45143c823989`, com SHA-256 do arquivo-fonte `FE63F13936DD16C19A8E16C89C7CE4CAD3AA0ED75E72360C3B5EB6E32CAFD65B`. A Vercel concluiu o build de produção com `VITE_PERSIST_PRIVATE_IMAGES=false` e `--skip-domain`. O domínio oficial ainda apontava para `e7de81a` antes da promoção. A Vercel depois confirmou o deploy `dpl_6LqneYQ7CCtBJGV6Dsu1nofyv2TE` como `READY` no domínio oficial. O branch `main` permaneceu em `e7de81a` porque a publicação foi feita pela CLI. [Produção](https://mesa-pi-lilac.vercel.app/app) · [Deploy e logs](https://vercel.com/marcrisfilhos-projects/mesa/6LqneYQ7CCtBJGV6Dsu1nofyv2TE)

O domínio oficial respondeu **HTTP 200** em `/app` e serviu o bundle `/assets/index-Bvc0YouT.js` anunciado no build da Vercel. O bundle apresentou os mesmos indicadores de persistência desativada que o build local com a flag `false`. O proprietário validou no domínio oficial, com mestre e jogador, login, fichas, Tabletop, mapas, tokens, combate, rituais e sincronização Realtime. A opção de cache persistente ficou desmarcada e desabilitada. O proprietário relatou que não identificou regressões nessa passagem.

Retirei somente a origem temporária do Preview de `ALLOWED_ORIGINS`. A comparação de digests confirmou a restauração da lista original e a preservação dos demais secrets. Os preflights de `private-auth`, `game-action` e `dice-roll` confirmaram **204** com a origem exata de produção e **403** para a origem removida. A retirada usou a configuração de secrets do Supabase, sem republicação de Edge Functions. Os recibos da promoção, do domínio e da retirada de origem ficam na pasta privada da publicação de `dice-roll`.

Foram aprovados **396 testes do candidato**, com 395 no pacote isolado e o teste de publicação e rollback no checkout Git de `15b3044`. O teste de sincronização de contratos passou após restaurar, somente na cópia de teste, os finais de linha LF do blob Git. A exportação do Windows havia convertido esse arquivo para CRLF. O teste de rollback precisa do histórico Git, ausente no pacote de código-fonte. O build local, o build da Vercel e `git diff --check` passaram.

A consulta após a promoção confirmou **42 versões de migração**, sem pendências, e os mesmos digests para **91 ataques combinados**, **91 proteções contra reenvio** e **cinco referências legadas**. A intervenção no frontend dispensou migrações e republicações de Edge.

### Rollback do frontend publicado

O deploy `dpl_CMjGnq4x1ML8SbTvfodDf7mmLVmU` de `e7de81a` permanece `READY`. O rollback troca o domínio de volta para esse deploy. As funções do backend e o histórico de migrações são independentes dessa troca.

```powershell
npx vercel rollback dpl_CMjGnq4x1ML8SbTvfodDf7mmLVmU --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

Confira o ID de `e7de81a` no domínio, a persistência desligada e o preflight da origem oficial. [Deploy anterior](https://vercel.com/marcrisfilhos-projects/mesa/CMjGnq4x1ML8SbTvfodDf7mmLVmU) · [Rollback na Vercel](https://vercel.com/docs/cli/rollback)

**Impacto de recursos.** A verificação do domínio leu **34.137 bytes** de HTML e JavaScript, servidos pela Vercel. Os preflights para produção retornaram zero byte de corpo. Os três preflights de recusa do Preview totalizaram **164 bytes** de corpo. A verificação técnica dispensou download de mídia. A última leitura de faturamento recebida em 04/12, no ciclo de 06/11 a 06/12, foi de **aproximadamente 410 MB disponíveis sem cache** e **4,89 GB com cache**, com zero excedente e margem de 120 MB após os 290 MB reservados.

## 33. Sincronização do Git e homologação da Fase C

### Integração da versão homologada

Em 04/12/2026, o domínio oficial aponta para `15b3044`. O `origin/main` aponta para `e7de81a`, ancestral de `15b3044`. O `main` local aponta para `cf447a6`. A branch local `codex/mesa-sync-main` foi preparada em `15b3044` e o ensaio de push confirmou o fast-forward de `e7de81a` a `15b3044`.

Os commits `67fafd9`, `22fc738` e `15b3044` já incluem as regras, as migrações das fases LOW EGRESS, as fixtures, os testes e a documentação versionada. Não há commit posterior ao candidato nos refs inspecionados. As revisões posteriores de `AGENTS.md`, `README.md`, deste relatório, do backlog e do relatório de reconciliação estão nos arquivos locais. Os SQLs corretivos de retenção e seus testes ficam nos arquivos de reconciliação, fora de `supabase/migrations`. No checkout anterior, 50 arquivos locais conferem com `15b3044` após normalização de finais de linha. Há duas versões locais diferentes do relatório final e do backlog. Preserve as duas até revisar as diferenças. As cópias privadas dos dois checkouts estão na pasta da homologação Fase C, em `git-preservation`.

A configuração da Vercel informava que a criação de deploys pela integração Git e os eventos de dispatch estavam desativados, com zero deploy hooks. Ainda assim, o fast-forward autorizado de `e7de81a` para `15b3044` gerou um deploy Git do mesmo commit e trocou o domínio oficial. O rollback restaurou o deploy homologado `dpl_6LqneYQ7CCtBJGV6Dsu1nofyv2TE`, com o mesmo hash de bundle e a persistência desligada. O `origin/main` permaneceu em `15b3044`. Depois do rollback, a API da Vercel confirmou a atribuição automática de domínios desativada. Para futuras integrações, confira a atribuição automática e o ID oficial antes e após o push. Use os dois checkouts atuais como fonte de evidência e versione a documentação e a reconciliação em commit separado.

```powershell
git fetch origin
git rev-parse --short origin/main
git rev-parse --short codex/mesa-sync-main
git merge-base --is-ancestor origin/main codex/mesa-sync-main
git push --dry-run origin refs/heads/codex/mesa-sync-main:refs/heads/main
# Após aprovação, somente com ancestralidade confirmada e o push simulado com sucesso.
git push origin refs/heads/codex/mesa-sync-main:refs/heads/main
git ls-remote origin refs/heads/main
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

O procedimento acima é o registro do fast-forward concluído em 04/12. Se `origin/main` apontar para outro commit em uma integração futura, examine sua ancestralidade e preserve as mudanças antes de atualizar a referência. [Git na Vercel](https://vercel.com/docs/git) · [Efeito do rollback na atribuição de domínios](https://vercel.com/docs/instant-rollback)

### Preview e medição

O Preview protegido de `15b3044` ficou `READY` com `VITE_PERSIST_PRIVATE_IMAGES=true` definido no build. Os dois valores públicos de conexão do Supabase vieram da configuração do Preview homologado. O primeiro build protegido de preparação ficou sem esses valores de branch e não recebeu autorização CORS. Somente o endereço definitivo foi adicionado a `ALLOWED_ORIGINS`. Durante a homologação, os preflights de `private-auth`, `game-action` e `dice-roll` retornaram 204 para produção e para o novo Preview, e 403 para a origem temporária antiga. A proteção da Vercel exigiu autenticação. O deploy oficial da fase de homologação foi `dpl_6LqneYQ7CCtBJGV6Dsu1nofyv2TE`, com a persistência desligada. [Deploy do Preview](https://vercel.com/marcrisfilhos-projects/mesa/4aiE5UW8runBkuBojRpUggAB5jkk)

Os **46 testes dirigidos** passaram. São 43 testes de cache, sincronização e Tabletop, mais três testes SQL locais de RLS, visibilidade e vínculos. A cobertura incluiu IndexedDB nativo, autorização e versão antes do reuso, isolamento de conta, revogação durante leitura, fallback, invalidação e LRU. A fixture de um mapa de **625.516 B**, tamanho publicado do Bar Bode Rouco, retornou os números abaixo. Os totais são corpos do mapa no adaptador local.

| Cenário local | Downloads integrais | Bytes de mapa | Assinaturas | Autorização / versão | Reusos persistentes | Bytes de mapa na fixture |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reabertura com a flag desligada | 1 | 625.516 | 1 | 1 / 1 | 0 | 0 |
| Primeira abertura com a flag ligada | 1 | 625.516 | 1 | 1 / 1 | 0 | 625.516 |
| Reabertura com a flag ligada | 0 | 0 | 0 | 1 / 1 | 1 | 625.516 |

### Evidência do desktop hospedado

O proprietário confirmou no Preview **um download integral** do mapa Bar Bode Rouco, de aproximadamente **626 KB**, e **zero novos downloads integrais após cinco F5**. Após fechar e reabrir o navegador, o mesmo mapa foi reaproveitado. O IndexedDB apresentou **um blob WebP de exatamente 625.516 bytes** em `blobs` e o registro correspondente em `records`. As requisições auxiliares ficaram na ordem de **1 KB por resposta**. A passagem não forneceu o total HTTP nem a contagem de autorizações e verificações de versão.

O fluxo de persistência continua limitado a mapas de cenas ativas compartilhadas. O componente de mapa é o único chamador que fornece o contexto de cena persistente. A leitura exige sessão atual, confirmação da cena e vínculo do mapa sob RLS, seguida da confirmação da versão no Storage. O proprietário confirmou no Preview a persistência no celular, o reaproveitamento após reabertura e os controles de desativar e limpar. Também aprovou substituição, atualização e revogação de acesso. Durante esses testes, não foi exibido mapa desatualizado ou não autorizado.

**Impacto de recursos.** O limite conjunto da rodada é de **15 MB**. A captura de 04/12 enviada para esta homologação mostra **4,59 GB de 5 GB usados sem cache** e **0,11 GB de 5 GB usados com cache**, sem excedente. O saldo aproximado é de **410 MB sem cache** e **4,89 GB com cache** no ciclo de 06/11 a 06/12. Depois de reservar **150 MB operacionais**, **100 MB para domingo** e **15 MB para a rodada**, a margem estimada é de **145 MB**. A verificação técnica até aqui baixou zero imagens. Os preflights autorizados retornaram zero byte de corpo. As três recusas da origem antiga somaram 164 bytes de corpo.

### Roteiro manual hospedado

1. Use o Preview protegido, com mestre e jogador, em desktop e celular. Trabalhe com uma cena compartilhada elegível e um mapa otimizado já existente, de preferência o Bar Bode Rouco. Use uma campanha de teste para alterar visibilidade, vínculo ou mapa. Em **Conta → Armazenamento local**, confirme que a opção está habilitada e marcada. Em um perfil persistente de teste, use **Limpar cache local** e abra o Tabletop.
2. No DevTools, registre o total **Transferido** da etapa e as requisições ao Supabase. Para medir o cache da aplicação, deixe **Disable cache** ativo enquanto o DevTools estiver aberto. Separe binários pelo tipo e tamanho, assinaturas pelas rotas de Storage, autorização pela leitura de `tabletop_scenes` e versão pela consulta de metadados do objeto. Conte somente as chamadas atribuíveis à etapa. Em **Application → IndexedDB → mesa-private-images-v1 → records**, anote quantidade e campo `bytes`. Registre também o espaço mostrado em **Armazenamento local**.
3. Após a carga fria, faça F5 e reabra o navegador mantendo o mesmo perfil e a mesma sessão. Aguarde mais de dois minutos desde a assinatura original antes da última reabertura. Espere a imagem correta, zero novo corpo integral na mesma versão e verificações de autorização e versão. Confirme que a entrada do mapa permanece e que a lista de registros não ganha retratos, tokens, NPCs ou pistas.
4. No perfil de teste de mestre, alterne a cena de teste para outra versão ou mapa já existente. Confira no jogador que só a versão atual aparece. Abra uma segunda aba, revogue o acesso ou retire o compartilhamento da cena de teste e verifique que o mapa fica indisponível. Confira isolamento em outra campanha, troca de conta e logout. Restaure os vínculos de teste após a verificação.
5. Pelo aplicativo, limpe o cache ou desative a opção em uma aba. Confirme a limpeza no painel e a propagação à outra aba. Em perfil descartável, bloqueie o armazenamento local ou teste com IndexedDB indisponível. O mapa autorizado deve continuar carregando sem criar persistência. A quota de 40 MB/80 objetos ou 100 MB/200 objetos, conforme o dispositivo, foi exercitada por fixture. Confira o limite exibido no dispositivo, sem preencher o cache hospedado.
6. Pare quando a soma observada de desktop e celular atingir 15 MB, se o saldo ameaçar as reservas ou se um mapa revogado ou antigo aparecer. Envie somente contagens por passagem, bytes, espaço local e resultado. Preserve URLs assinadas e dados de sessão no dispositivo.

Para cada passagem, registre **dispositivo, papel, cenário, downloads integrais, bytes de mídia, transferência HTTP total, autorizações, verificações de versão, assinaturas, reusos persistentes e bytes em disco**. O Egress faturado vem do painel do Supabase e tem janela própria.

### Ativação e retorno

Após validar a matriz hospedada e receber autorização específica, gere um build de produção do código homologado com `--prod --skip-domain --build-env VITE_PERSIST_PRIVATE_IMAGES=true`. Valide o build pronto, confirme o ponto de retorno e então promova esse deploy de produção. Um Preview promovido diretamente seria reconstruído com as variáveis de produção. Após aceitar o domínio oficial, retire somente a origem temporária da Fase C, comparando antes a lista ativa com o recibo privado. [Promoção e rebuild na Vercel](https://vercel.com/docs/deployments/promoting-a-deployment)

```powershell
npx vercel deploy --prod --skip-domain --build-env VITE_PERSIST_PRIVATE_IMAGES=true --project mesa --scope marcrisfilhos-projects
npx vercel inspect $env:MESA_VERCEL_PHASE_C_DEPLOYMENT --scope marcrisfilhos-projects
npx vercel promote $env:MESA_VERCEL_PHASE_C_DEPLOYMENT --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

Para retomar imediatamente o build desligado de `15b3044`, use o deploy estável já verificado e confira o domínio. Em dispositivos usados para a homologação, limpe o armazenamento local pelo próprio Preview antes de tirar sua origem, quando houver acesso. [Deploy estável com flag desligada](https://vercel.com/marcrisfilhos-projects/mesa/6LqneYQ7CCtBJGV6Dsu1nofyv2TE)

```powershell
npx vercel rollback dpl_6LqneYQ7CCtBJGV6Dsu1nofyv2TE --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

## 34. Ativação definitiva da Fase C

Em 04/12/2026, após a aprovação dos testes no Preview, a Vercel compilou o commit `3df245c` com `VITE_PERSIST_PRIVATE_IMAGES=true` e `--skip-domain`. Esse commit é a integração documental de `15b3044`. O código da aplicação e do backend é o mesmo do candidato homologado. Os 45 nomes de arquivos do build versionados por conteúdo conferiram com o Preview, incluindo `/assets/index-CMRzm5pN.js`. O domínio oficial permaneceu no build anterior até a promoção explícita de `dpl_J2TTnqP1Swy7HtfUV6Xq3ETbrdvB`. [Deploy da Fase C](https://vercel.com/marcrisfilhos-projects/mesa/J2TTnqP1Swy7HtfUV6Xq3ETbrdvB)

O domínio oficial retornou **HTTP 200** em `/app` e no bundle de produção. O JavaScript continha os caminhos de persistência habilitados, incluindo a chave de preferência do dispositivo e a comunicação de revogação entre abas. O menu da conta mantém os controles para desativar e limpar o cache local. A persistência automática continua limitada aos mapas autorizados de cenas compartilhadas.

A promoção reativou a atribuição automática de domínios da Vercel. Restaurei a atribuição manual que estava em vigor antes da promoção, para que a sincronização dos relatórios e futuros pushes não substituam o build ativo. O procedimento de publicação continua exigindo a flag explícita no build de produção. [Atribuição e rollback na Vercel](https://vercel.com/docs/instant-rollback)

Retirei apenas a origem temporária da Fase C de `ALLOWED_ORIGINS`, com os demais secrets e as origens anteriores preservados. `private-auth`, `game-action` e `dice-roll` retornaram **204** para a origem oficial e **403** para a origem removida. A ativação dispensou migrações e republicações de Edge. O deploy anterior `dpl_6LqneYQ7CCtBJGV6Dsu1nofyv2TE` continua `READY` como retorno com a persistência desligada. [Domínio oficial](https://mesa-pi-lilac.vercel.app/app) · [Deploy de retorno](https://vercel.com/marcrisfilhos-projects/mesa/6LqneYQ7CCtBJGV6Dsu1nofyv2TE)

**Impacto de recursos.** A verificação inicial no domínio oficial leu 35.305 bytes de HTML e JavaScript servidos pela Vercel, sem baixar mapas. Os preflights de produção retornaram zero byte de corpo e os três preflights de recusa do Preview somaram 164 bytes. A última captura de cobrança da rodada, em 04/12, mostrou aproximadamente **410 MB sem cache** e **4,89 GB com cache** disponíveis. Esses valores são da janela do painel do Supabase. O total da navegação manual em desktop e celular não foi informado.

## 35. Fase C2: expansão controlada

### Retenção e autorização

A reprodução local visitou três mapas como mestre, um ativo compartilhado e dois de preparação. Na Fase C, somente o ativo compartilhado passava pela regra de persistência. Na Fase C2, os três passam quando a leitura atual da cena sob RLS confirma o vínculo do mapa e a propriedade da campanha. Se os mapas visitados forem todos ativos ao longo da passagem, podem existir mais entradas em disco. O menu antigo mantinha a última leitura enquanto permanecia aberto, então esse contador também podia divergir do IndexedDB. O menu agora reage às gravações e remoções confirmadas, inclusive entre abas, e calcula os totais por categoria usando somente metadados locais.

Trocar a cena visualizada pelo mestre não exclui a anterior. Um mapa substituído, removido ou cuja versão mudou é invalidado. Para o jogador, uma leitura atual que confirme a perda da cena compartilhada retira o contexto anterior. A revalidação de cada leitura no IndexedDB consulta o vínculo atual e a versão do objeto no Storage. Uma falha transitória impede o uso naquele momento e não significa revogação definitiva. RLS, bucket privado e duração das assinaturas foram preservados.

| Mídia | Critério |
| --- | --- |
| Mapas | Mestre da campanha pode conservar ativos, privados e de preparação. Jogador usa somente a cena ativa e compartilhada confirmada. |
| Retratos próprios | Binário da ficha pessoal, com proprietário, slot e caminho conferidos. |
| Tokens próprios | Prévia integral Base, Combate e Caído da ficha pessoal. Miniaturas e cartões compactos preservam o comportamento anterior. |
| Equipamento | Integrais já solicitados no detalhe ou na Criação. Exige Criação acessível, tipo elegível e o último asset confirmado. |
| NPC e criatura do mestre | Retrato e token já solicitados no editor de NPC narrativo. Exige propriedade da campanha e vínculo exato do campo no NPC. Imagens das Criações privadas de NPCs e criaturas também exigem a visibilidade privada e o asset vigente dessa Criação. |
| Capas e apresentação | Seguem o fluxo de miniaturas embutidas. Gravar essas miniaturas repetiria bytes já incluídos no JSON. |
| Retratos compartilhados, tokens de terceiros, retratos e tokens de NPCs ou criaturas revelados | Permanecem no fluxo em memória. Um acesso por ficha, cena ou combate pode depender de políticas diferentes, inclusive ocultação de identidade. |
| Pistas e documentos secretos | Exclusivamente em memória. |

A chave de disco inclui usuário, contexto, id, caminho e variante integral. Provas de autorização distintas em memória não compartilham trabalho em voo. Mapas com autorização atual para o mesmo usuário e a mesma cena podem aproveitar os bytes já gravados. Controle transacional por conta bloqueia a reinserção de respostas antigas. Logout, troca de conta, alterações de papel, perda de campanha, remoções e substituições observadas usam a invalidação existente. Conteúdo removido de outro dispositivo só pode ser identificado localmente quando chegam os eventos ou ocorre nova validação. Qualquer arquivo que já tenha sido copiado pelo proprietário do dispositivo pode permanecer fora do controle da aplicação.

O teto de **40 MB e 80 objetos** em dispositivos com até 4 GB de memória também vale quando a memória é desconhecida. Nos demais, o teto é **100 MB e 200 objetos**. Cada teto vale para o dispositivo como um todo. O IndexedDB faz LRU sem alterar arquivos no Storage. O descarte de disco preserva as imagens em uso pelo pool da aba atual. A memória de outras abas tem seu próprio ciclo de vida. O menu mostra somente os registros da conta atual. Exceder a quota ou não dispor de IndexedDB mantém o caminho autorizado em memória.

### Benchmark local

Execute `node scripts/bench-private-images-c2.mjs`. A fixture usa um mestre, cinco jogadores, tamanhos medidos dos mapas Bar Bode Rouco e Hospital e conteúdos sintéticos para as demais imagens. O caminho percorre fichas, trocas de mapas, capas, retratos, tokens, combate, NPCs e equipamento. O recorte contabiliza os corpos de imagem e as respostas simuladas de metadados, incluindo a miniatura embutida.

| Modo | Downloads | Imagens (B) | Metadados (B) | Autorizações / versões | REST | Hits de disco / memória | Disco (B), seis perfis | Descartes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| C1, frio | 50 | 9.958.480 | 151.486 | 6 / 50 | 112 | 0 / 0 | 3.753.096 | 0 |
| C1, mesma aba | 0 | 0 | 149.084 | 6 / 50 | 62 | 0 / 50 | 3.753.096 | 0 |
| C1, reabertura | 44 | 6.205.384 | 151.228 | 6 / 50 | 106 | 6 / 0 | 3.753.096 | 0 |
| C2, frio | 50 | 9.958.480 | 152.072 | 39 / 50 | 145 | 0 / 0 | 8.511.480 | 0 |
| C2, mesma aba | 0 | 0 | 149.670 | 39 / 50 | 95 | 0 / 50 | 8.511.480 | 0 |
| C2, segunda sessão, F5 ou reabertura | 11 | 1.447.000 | 150.209 | 39 / 50 | 106 | 39 / 0 | 8.511.480 | 0 |

A economia líquida foi de **4.759.403 B por reabertura do roteiro de seis perfis**, com 33 downloads a menos. A primeira visita acrescentou 586 B de metadados. Na reabertura, as validações adicionais substituíram assinaturas e a quantidade de requisições permaneceu igual. Na amostra de execução, o replay de reabertura passou de aproximadamente 47 ms para 12 ms no adaptador. A latência de rede e de dispositivos reais não foi medida. A fixture em memória não mede a quota física do navegador, exercitada à parte no teste de IndexedDB nativo. Esses dados não representam Egress faturado.

Os filtros de vínculo seguem o contrato de filtros embutidos com junção interna do PostgREST. A autorização no banco permanece nos predicados RLS existentes. [Filtros de relações no PostgREST](https://docs.postgrest.org/en/stable/references/api/resource_embedding.html#top-level-filtering)

### Homologação e rollback

1. Em ambiente local e com dados de teste, habilite `VITE_PERSIST_PRIVATE_IMAGES=true` e `VITE_PERSIST_PRIVATE_IMAGES_C2=true`. Como mestre, abra as três cenas da fixture, incluindo uma de preparação. Confirme que o menu aberto atualiza contagem e espaço. Retorne a uma cena anterior e verifique o reuso.
2. Como jogador, confira apenas a cena ativa compartilhada, seus retratos e tokens próprios e um equipamento acessível. Com mestre em outra aba, substitua e revogue o mapa e oculte um token ou NPC observado. Confirme ausência de bytes persistentes para conteúdo transitório ou secreto e bloqueio da versão anterior.
3. Faça F5, feche e reabra, alterne conta, teste logout, limpeza e IndexedDB indisponível. Repita em desktop e celular na homologação de navegador real.
4. Gere novo build com `VITE_PERSIST_PRIVATE_IMAGES=true` e `VITE_PERSIST_PRIVATE_IMAGES_C2=false` para voltar à Fase C. Ao entrar, o build descarta entradas exclusivas da expansão. O ponto Git anterior está em `mesa-c2-base` (`731022c`). Em rollback para um build que antecede a expansão, use **Conta → Armazenamento local → Limpar cache local** para retirar dados já armazenados no perfil.

Nenhuma alteração remota, migração ou Edge Function depende desta implementação. O caminho de produção permanece no build anterior. Os testes de navegador real em celular e a verificação do contrato das consultas no Preview ficam para uma homologação autorizada.

O `npm test` terminou com **400 aprovados, zero falhas e zero ignorados**. A suíte executou o IndexedDB nativo em Chromium local, incluindo troca de papel, quota, remoção de versões obsoletas, isolamento e invalidação entre conexões. O SQL histórico empregado pela fixture foi lido com os finais de linha LF do Git numa cópia de teste isolada. `npm run build` passou com a Fase C ativa e com a C2 ligada e desligada. `git diff --check` passou e as 32 regras foram conferidas linha a linha.

### Arquivos da Fase C2

- Cache e autorização em `src/lib/private-image-policy.js`, `src/lib/private-image-cache.js`, `src/lib/private-image-memory.js`, `src/lib/private-image-persistence.js` e `src/context/AuthContext.jsx`.
- Renderização e armazenamento local em `src/components/PrivateImage.jsx`, `src/components/LocalImageStorage.jsx`, `src/components/tabletop/TabletopWorld.jsx` e `src/pages/TabletopPage.jsx`.
- Pontos de consumo em `CharacterPortrait.jsx`, `TokenPanel.jsx`, `ContentImage.jsx`, `ContentPanel.jsx`, `CreationImage.jsx` e `NarrativeNpcPanel.jsx`.
- Flag em `.env.example`, regressões em `tests/private-image-persistence.test.mjs` e benchmark em `scripts/bench-private-images-c2.mjs`.
- Atualizações em `RELATORIO_FINAL_MESA_LOW_EGRESS.md`, `RELATORIO_EGRESS_MESA_V2.md` e nos documentos `MESA_LOW_EGRESS.md`, `NETWORK_BUDGETS.md` e `OPTIMIZATION_CHECKLIST.md`.

## 36. Preview de homologação da Fase C2

Em 04/12/2026, o candidato local `323db680ccf5d5ba1def22869862f5f6982ae99e` foi empacotado a partir de `mesa-c2-base` (`731022c`). Os 17 arquivos de código, teste e benchmark do candidato conferiram com a cópia da suíte de 400 testes. As **32 regras MESA LOW EGRESS** foram comparadas linha a linha. A Vercel concluiu o build do Preview com `VITE_PERSIST_PRIVATE_IMAGES=true` e `VITE_PERSIST_PRIVATE_IMAGES_C2=true`. O domínio oficial permaneceu no deploy estável de Fase C `dpl_J2TTnqP1Swy7HtfUV6Xq3ETbrdvB` e respondeu 200 com seu bundle original. O candidato segue na branch local `codex/mesa-c2-preview`. [Preview protegido](https://mesa-926aoiwf7-marcrisfilhos-projects.vercel.app/) · [Build](https://vercel.com/marcrisfilhos-projects/mesa/Dz573DZ3YtktuZXhthAf54WDczci) · [Deploy estável](https://vercel.com/marcrisfilhos-projects/mesa/J2TTnqP1Swy7HtfUV6Xq3ETbrdvB)

Somente a origem exata `https://mesa-926aoiwf7-marcrisfilhos-projects.vercel.app` foi adicionada à lista anterior de `ALLOWED_ORIGINS`. A Vercel exigiu autenticação para abrir o Preview. `private-auth`, `game-action` e `dice-roll` retornaram 204 para as origens exatas de produção e do Preview novo, e 403 para a origem removida na Fase C. Os demais secrets conferiram pelos digests. A autorização CORS permite alcançar as funções. A sessão, o vínculo de mídia e sua versão continuam sendo verificados antes de reutilizar o conteúdo.

Os **12 testes dirigidos** de cache, IndexedDB nativo, autorização, RLS, cenas e vínculos passaram novamente no checkout validado. As fixtures confirmaram que uma recusa de acesso impede a leitura persistente, que uma versão anterior não pode voltar após a substituição e que papel, quota e invalidação mantêm o escopo. A desativação isolada foi validada localmente com a Fase C ativa e a C2 desligada. A passagem com contas reais no Preview, incluindo celular, permanece pendente.

### Orçamento e verificações de autorização

A captura Supabase **All projects** mostrou **4,60 GB usados de 5 GB sem cache** e **0,11 GB de 5 GB com cache**, sem excedente, no ciclo de **06/11 a 06/12/2026**. O saldo estimado é de **400 MB sem cache** e **4,89 GB com cache**. O limite conjunto da homologação é de **15 MB**, com **150 MB de reserva operacional**, **100 MB para domingo** e **135 MB de margem** pelo painel. A verificação técnica do Preview dispensou transferência de imagens. As respostas autorizadas de preflight tiveram corpo vazio e as recusas da origem antiga totalizaram 164 bytes.

Na fixture fria de seis perfis, as **33 verificações extras de autorização** elevaram o total de **112 a 145 requisições** e acrescentaram **586 bytes de JSON medidos**, sem aumento nos bytes de imagem. Esse custo não inclui headers, latência real nem tempo do PostgreSQL. Na reabertura, as 33 verificações tomaram o lugar de 33 assinaturas, mantendo **106 requisições** e com **4.759.403 bytes líquidos economizados** no roteiro. As chamadas equivalentes simultâneas compartilham a operação em voo. A autorização e a versão são verificadas a cada reaproveitamento relevante, sem polling de imagens.

### Passagem manual curta

1. **Mestre, desktop.** Abra o Tabletop de uma campanha de teste. Com **Conta → Armazenamento local** aberto, visite um mapa compartilhado e dois mapas já existentes de preparação. Volte ao primeiro. Confira o crescimento de **Mapas** e o reuso sem novo download integral. Na mesma passagem, abra um retrato próprio, a prévia integral de um token próprio, um equipamento e uma mídia do editor de NPC ou criatura privada. Confira as categorias que receberam um binário. Miniaturas embutidas continuam no fluxo existente.
2. **Jogador, desktop.** Abra apenas a cena compartilhada e uma mídia própria. Em dados de teste, troque a versão do mapa e depois retire o compartilhamento, oculte um token ou NPC e verifique que a versão antiga e a mídia ocultada ou revogada somem. Faça logout ou alterne para outro usuário na mesma origem. Confirme que a conta seguinte vê apenas seus próprios registros e recursos autorizados.
3. **Celular e rede.** Com perfil autorizado, abra um mapa e uma categoria nova. Faça um F5 e uma reabertura no mesmo perfil, conferindo os reusos. Em desktop, use o painel Network para anotar, numa única passagem fria e numa quente, quantidade e bytes de downloads integrais, consultas de vínculo e versão, assinaturas e **Transferido**. Some desktop e celular e interrompa ao atingir 15 MB. Verifique o limite exibido. A quota e o descarte perto do teto já foram exercitados na fixture nativa, sem preencher o dispositivo no Preview.

Compartilhe apenas resultados e contagens. Use ativos existentes em campanha de teste, com o menor número de cargas frias necessário. A restauração da Fase C original foi testada com `VITE_PERSIST_PRIVATE_IMAGES=true` e `VITE_PERSIST_PRIVATE_IMAGES_C2=false`. Como a segunda variável é de build, o teste de desativação isolada usa o build local de fallback, mantendo um único Preview autorizado.

### Procedimento de publicação

Após aprovação manual e autorização final, confirme o saldo, o candidato homologado, o deploy de retorno e a atribuição manual de domínios na Vercel. Sincronize por fast-forward com o GitHub somente após rever o estado do `main`. Prepare um build de produção sem atribuir o domínio e confira as duas flags e os artefatos antes de promover.

```powershell
npx vercel deploy --prod --skip-domain --build-env VITE_PERSIST_PRIVATE_IMAGES=true --build-env VITE_PERSIST_PRIVATE_IMAGES_C2=true --project mesa --scope marcrisfilhos-projects
npx vercel inspect $env:MESA_VERCEL_C2_DEPLOYMENT --scope marcrisfilhos-projects
npx vercel promote $env:MESA_VERCEL_C2_DEPLOYMENT --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

Valide o domínio e uma passagem curta de mestre e jogador. Preserve a atribuição manual se a promoção reativá-la e retire a origem temporária somente após concluir o uso do Preview. O retorno imediato é `npx vercel rollback dpl_J2TTnqP1Swy7HtfUV6Xq3ETbrdvB --scope marcrisfilhos-projects`. Esse deploy mantém a Fase C. O ponto Git anterior é `mesa-c2-base`. Quando o retorno for feito por novo build, a C2 pode permanecer desligada mantendo a persistência da Fase C. A operação efetiva está registrada abaixo.

## 37. Publicação da Fase C2

Em 04/12/2026, o proprietário autorizou publicar a C2 sem concluir a passagem manual adicional no Preview. Essa passagem com mestre e jogador em desktop e celular ficou pendente. A validação da publicação usou a suíte local de **400 testes**, seguida da execução de **49 testes dirigidos** no candidato exato, todos aprovados. O recorte cobriu autorização sob RLS, revogação, isolamento entre contas, versão, retomada de cenas, IndexedDB e limites.

O build de produção de `323db680ccf5d5ba1def22869862f5f6982ae99e` ficou pronto com `VITE_PERSIST_PRIVATE_IMAGES=true` e `VITE_PERSIST_PRIVATE_IMAGES_C2=true`. Os **45 artefatos versionados por conteúdo** conferiram com o Preview. A Vercel manteve o deploy estável durante o build e atribuiu o domínio somente após a promoção explícita de `dpl_ADC4tTwVQqwGyaMCgUbprQByciQf`. [Deploy da C2](https://vercel.com/marcrisfilhos-projects/mesa/ADC4tTwVQqwGyaMCgUbprQByciQf)

O domínio oficial retornou **200** para `/app` e para o bundle `/assets/index-JWX53cKu.js` do Preview. A atribuição automática de domínios permaneceu desativada. Retirei somente a origem temporária da C2 de `ALLOWED_ORIGINS`, com as demais origens e secrets preservados. Os três preflights de produção retornaram **204** com a origem exata e os três do Preview removido retornaram **403**. Esta publicação usou o backend existente, sem executar migrações ou republicar Edge Functions.

O deploy de Fase C `dpl_J2TTnqP1Swy7HtfUV6Xq3ETbrdvB` permanece **READY** para retorno. O ponto Git `mesa-c2-base` permanece em `731022c`. A integração do candidato e do registro de publicação no `main` usa fast-forward com a atribuição manual de domínios. As 32 linhas das regras MESA LOW EGRESS conferem com a base.

```powershell
npx vercel rollback dpl_J2TTnqP1Swy7HtfUV6Xq3ETbrdvB --scope marcrisfilhos-projects
npx vercel inspect https://mesa-pi-lilac.vercel.app --scope marcrisfilhos-projects
```

**Impacto de recursos.** A verificação da publicação leu **39.994 bytes** de HTML e JavaScript servidos pela Vercel, sem baixar mídia. Os preflights de produção tiveram corpo vazio e os três preflights de recusa do Preview totalizaram 164 bytes. A última leitura de faturamento recebida nesta fase indicou **400 MB sem cache** e **4,89 GB com cache** disponíveis no ciclo de 06/11 a 06/12.

## Melhorias locais de jogabilidade, fichas e Tabletop

O trabalho parte do `main` remoto `7678926`, conferido no GitHub. A tag local `mesa-jogabilidade-base` e o deploy C2 `dpl_ADC4tTwVQqwGyaMCgUbprQByciQf` são os pontos de retorno. A rodada é local. As 32 regras MESA LOW EGRESS e as duas flags da C2 permanecem como na base.

- **Fichas.** A fila de gravação pertence à sessão autenticada. Fechar ou trocar de página desmonta a tela imediatamente e a fila confirma as alterações em segundo plano. Uma ficha reaberta observa a mesma fila; edição de conteúdo e comandos de recurso usam as revisões confirmadas. O navegador só recebe aviso de saída quando há uma gravação real pendente. A tela exibe falhas que exigem ação e conserva o rascunho durante a sessão. A saída da conta encerra o processamento daquela identidade.
- **Tokens vinculados.** A origem do problema era a restrição do teste de PV a fichas de jogadores no SQL que escolhe a imagem. O estado visual agora acompanha PV de NPCs e criaturas com ficha. SAN mantém a regra anterior de jogadores. A queda usa a imagem Caída autorizada ou o efeito visual existente. A recuperação volta à aparência configurada. A atualização usa a linha do token e preserva geometria, identidade, visibilidade e vínculo. Os PV particulares de uma instância de combate continuam independentes dos PV da ficha da criatura.
- **Ocultação.** No Tabletop, o mestre abre **Ferramentas → Ocultação de áreas**. **Desenhar** cria um retângulo, **Editar** permite selecionar, mover, redimensionar, revelar, ocultar novamente ou excluir e **Mover câmera** permite ajustar o enquadramento também por toque. Há até 64 áreas por cena, inclusive sobrepostas. Jogadores veem preto opaco, o mestre vê o mapa sob a camada escura e tokens autorizados ficam acima. A ocultação é visual e o navegador mantém o mapa integral para renderizá-lo.

### Impacto de recursos

| Operação | HTTP adicional | Gravações | Imagem do mapa |
|---|---:|---:|---:|
| Entrada, F5 ou reconexão da cena | 1 leitura projetada de ocultação | 0 | cache e consultas de mapa já existentes |
| Prévia, arraste, redimensionamento em curso ou cancelamento | 0 | 0 | 0 novos downloads |
| Confirmação de criação, movimento, tamanho, revelar, ocultar ou excluir | 1 RPC para o mestre | até 1 linha da cena | 0 novos downloads |
| Atualização recebida por Realtime | 0 | 0 | 0 novos downloads |
| Conflito de revisão | 1 leitura de recuperação após a RPC recusada | 0 | 0 novos downloads |
| Queda ou recuperação na ficha | 0 chamadas adicionais para o estado visual | até 1 atualização derivada por token afetado na transação existente | 0 novos downloads do mapa |

A ocorrência de Realtime da ocultação usa o canal da cena. O JSON compacto de uma fixture mediu **187 bytes para uma área** e **7.243 bytes para 64 áreas**, antes de cabeçalhos, compressão e envelope de Realtime. A fixture de renderização confirmou a mesma Blob URL e a mesma contagem de downloads do mapa ao editar a ocultação. A troca do asset de um token usa os caches já existentes e pode baixar o binário específico quando estiver ausente nos caches. Esta rodada não mediu transferência faturada do Supabase.

### Validação local e arquivos

`npm test` aprovou **411 testes**, sem falhas ou ignorados. `npm run build` passou com as duas flags da C2 definidas como `true`. `git diff --check` passou.

A suíte local cobre a desmontagem e a reabertura da ficha, concorrência, tentativas de recuperação, isolamento entre contas, deduplicação, queda e recuperação de tokens, transformações, autorização PostgreSQL, gestos, persistência por cena, revisões e reaproveitamento da Blob URL. A cadeia de migrações e o SQL de compensação foram executados em PostgreSQL local. A fixture histórica de contratos usou os finais de linha LF do blob Git para evitar diferenças introduzidas pelo checkout do Windows. O arquivo publicado permanece idêntico no Git.

- **Fichas e sessão.** `src/components/character`, `src/components/creatures`, `PrivateServices.jsx`, `SheetSaveNotices.jsx`, `TabletopEncounter.jsx`, `TabletopSheetWindow.jsx`, `query-cache.js`, `session-sheet-writers.js` e `sheet-write-coordinator.js`.
- **Tabletop.** `TabletopPage.jsx`, `tabletop.css`, `TabletopWorld.jsx`, `TabletopFog.jsx`, `tabletop-fog.js` e `tabletop-token-motion.js`.
- **Banco e testes.** As duas migrações em `supabase/migrations`, a compensação em `supabase/rollbacks` e cinco arquivos em `tests`.

Ficam para a homologação em ambiente de teste a passagem em navegador real com mestre e jogador, a edição por toque e a recepção Realtime entre dois dispositivos.

### Sequência para publicação futura

1. Revise o candidato na branch local `codex/mesa-jogabilidade-tabletop`. Confirme o projeto Supabase, a configuração de atribuição manual do domínio da Vercel, o deploy estável e os backups. Homologue primeiro em ambiente de teste com mestre e jogador, usando mapa existente. Confirme fechamento e reabertura de fichas, queda e recuperação, edição com toque, troca de cena e atualização Realtime.
2. Compare o histórico com o relatório de reconciliação e execute o dry run padrão. O resultado esperado, partindo da baseline registrada, contém somente `20261210123000_linked_token_down_state.sql` e `20261210124000_tabletop_scene_fog.sql`, nessa ordem. Qualquer diferença exige conferência antes de aplicar. A cadeia e a compensação do estado Caído já foram verificadas no PostgreSQL local.

```powershell
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
```

3. Após aprovação específica, aplique as duas migrações na ordem do dry run e confirme um novo dry run vazio. Prepare o artefato de produção com as duas flags habilitadas e com `--skip-domain`. Valide-o e obtenha aprovação antes de promover. Sincronize o GitHub por fast-forward depois de verificar que o push preservará o domínio oficial. A etapa dispensa republicação de Edge Functions.

```powershell
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --skip-vault
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
npx vercel deploy --prod --skip-domain --build-env VITE_PERSIST_PRIVATE_IMAGES=true --build-env VITE_PERSIST_PRIVATE_IMAGES_C2=true --project mesa --scope marcrisfilhos-projects
```

Na janela aprovada de promoção, defina `$mesaDeploy` como o ID do artefato de produção já validado.

```powershell
npx vercel inspect $mesaDeploy --scope marcrisfilhos-projects
npx vercel promote $mesaDeploy --scope marcrisfilhos-projects
```

Na branch homologada, confirme a atribuição manual do domínio e a ancestralidade antes de atualizar o GitHub. Prossiga com o push somente se `merge-base` retornar 0.

```powershell
git fetch origin main
git merge-base --is-ancestor origin/main HEAD
git push origin HEAD:main
```

O último histórico remoto documentado contém 42 versões e inclui a baseline de retenção com exceção. A conferência de destino, histórico e dry run remoto ficam para a janela autorizada. A exceção de retenção e a preservação dos 91 ataques e das cinco referências continuam fora do escopo. [Histórico e exceção](RELATORIO_RECONCILIACAO_MIGRACOES.md#fechamento-após-a-promoção)

### Rollback

Retorne primeiro o domínio ao deploy C2 conhecido. A versão anterior ignora a nova camada e as áreas permanecem no banco. Se for preciso restaurar também o comportamento visual anterior dos tokens, faça backup e use o SQL local de `supabase/rollbacks/20261210123000_linked_token_down_state.sql` para preparar uma migração compensatória versionada, com revisão e autorização específicas. Ela restaura os resolvedores anteriores e remove apenas a coluna derivada de queda. O histórico aplicado e as áreas ficam disponíveis para uma retomada.

```powershell
npx vercel rollback dpl_ADC4tTwVQqwGyaMCgUbprQByciQf --scope marcrisfilhos-projects
```

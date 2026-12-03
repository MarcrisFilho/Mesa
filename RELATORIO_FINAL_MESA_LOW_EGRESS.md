# MESA LOW EGRESS — Validação consolidada e preparação de publicação

**03/12/2026 · Fase 5 · Próxima sessão em 06/12/2026**

## 1. Situação da versão

O candidato está **pronto para iniciar homologação**. A verificação local cobriu os contratos de rede das quatro fases e a sequência de atualização e rollback sobre o mesmo banco de teste. A homologação no Preview ainda depende de mestre e jogador, desktop e celular, validação cruzada das permissões e saldo atualizado. Produção permanece na referência `e7de81a` com `VITE_PERSIST_PRIVATE_IMAGES=false`. A Fase 5 usou zero Egress do projeto e não publicou serviços, frontend ou migrações.

As imagens baixadas no roteiro de referência passaram de **93,21 MB a 9,40 MB** com cache binário em memória e arquivos otimizados, uma economia de **89,9%**. Em uma segunda visita equivalente com persistência habilitada no ensaio da Fase C, foram **2,41 MB de imagens** e nenhum download de mapa. Nas novas comparações das Fases 1 a 4, o replay com seis contas reduziu os corpos HTTP mais os frames observados em **19,3% na investigação, 29,9% no combate e 9,7% na sessão intensa**, antes de contabilizar mídia. A economia de rede da reabertura quente vem principalmente dos mapas.

## 2. Arquitetura atual

React/Vite serve a interface na Vercel. Supabase mantém Auth, PostgREST/RPC, PostgreSQL com RLS, Realtime, Storage privado e Edge Functions. TanStack Query concentra consultas e invalidação por identidade de acesso. Mídia privada tem projeções de metadados, URLs assinadas, deduplicação binária, `Blob` e Object URLs. IndexedDB permanece opcional e limitado a mapas integrais de cenas compartilhadas com a campanha. Rolagens, alterações de recursos e início de combate continuam validados no servidor. [Política permanente](docs/performance/MESA_LOW_EGRESS.md) · [Checklist](docs/performance/OPTIMIZATION_CHECKLIST.md)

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

`node scripts/bench-low-egress-phase5.mjs` executa o replay de evidências V3/Fases 1–4 usando as mesmas frequências nos dois braços. Cada cenário representa quatro horas virtuais com um mestre e cinco jogadores. As interações são ponderadas a partir de amostras locais de HTTP, PGlite e WebSocket. A trilha de mídia executa o pool real com dois corpos sintéticos. Os vetores e frequências, por fonte, cenário e papel, estão em `phase5Consolidation.sessions`. A execução preserva as evidências, e `--record` atualiza exclusivamente a seção e as linhas novas da Fase 5. [Linha de base](docs/performance/NETWORK_BASELINE.json) · [Matriz de ações](docs/performance/ACTION_NETWORK_COSTS.csv)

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

Por ação, a matriz registra módulo, cenário, papel, contagem por método, status, fontes de custo e as linhas comparativas das fases. Os ganhos mais frequentes são zero PATCH de autosave sem alteração, zero GET de catálogo quando fechado, zero leitura repetida de cena já vista e uma confirmação de edição visual sem buscar a lista inteira. O orçamento de validação da conta segue sendo 1 GET de 134 B por ciclo. [Matriz completa](docs/performance/ACTION_NETWORK_COSTS.csv) · [Orçamentos técnicos](docs/performance/NETWORK_BUDGETS.md)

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

Resultado no recorte consolidado. Para as regras cobertas parcialmente, o quadro registra o limite da evidência. [Política MESA LOW EGRESS](docs/performance/MESA_LOW_EGRESS.md)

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

Escrita de recurso saturado é a violação reproduzida. O SQL mantém histórico e incrementa revisão até para 0 → 0, exigindo preservar reconhecimento, idempotência e sincronização do cliente anterior antes de eventual mudança. Lotes grandes de NPCs com Base64, distribuição do catálogo, múltiplas abas e a frequência de checagens de conta são recortes para medir com evidência de autorização equivalente. Manter a consulta de conta protege revogação. As Fases 1 e 4 acrescentam uma sequência operacional de duas migrações e uma Edge. O rollback compensa somente funções e preserva dados. Memória em D reteve 6.984.600 B em 12 blobs nos dois braços após uso. Heap/GC reais do navegador, p95 hospedado, CPU e estatísticas completas de PostgreSQL ficaram sem medida. [Backlog priorizado](docs/performance/OPTIMIZATION_BACKLOG.md)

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

Antes de começar, abra **Supabase → Usage → All projects**. Anote ciclo, timestamp e Egress sem/com cache. Use até 40 MB para homologação e preserve 150 MB operacionais. Desconte também os 100 MB de cada sessão ainda reservada em 03/12 e 05/12 e planeje 100 MB para 06/12 no ciclo em que a sessão efetivamente ocorrer. Se o saldo não sustentar os compromissos daquele ciclo, adie a homologação. Faça uma passagem de mestre e jogador em desktop e uma checagem dirigida no mobile, com dados de teste e um só mapa conhecido para validar reuso.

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

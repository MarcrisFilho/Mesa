# MESA LOW EGRESS — Orçamentos por ação

Metas de desenvolvimento iniciais, registradas em 02/12/2026. Aplicam-se a cada ação e aos efeitos indiretos esperados. Os jogadores podem usar o aplicativo livremente. A auditoria de consumo por ação poderá atualizar estas metas quando houver linha de base representativa.

## Metas iniciais

| Ação | Cenário | Meta | Exceção a registrar |
| --- | --- | --- | --- |
| Abrir menu, alterar tema, recolher painel, alterar zoom | Interação local com dados disponíveis | Zero requisições adicionais atribuíveis à ação | Dependência funcional demonstrável de dado ainda não carregado |
| Selecionar token já carregado | Mesma versão autorizada | Zero downloads adicionais | Seleção inicia ação distinta que precisa de outra variante |
| Movimentar token | Arrasto seguido de soltura | Uma confirmação definitiva no caminho normal. Contabilizar tráfego temporário separadamente | Revisão concorrente, reconciliação ou retry idempotente |
| Alterar PV, PE ou SAN | Variação válida de um recurso | Uma operação principal quando possível. Aplicar a confirmação granular | Leituras de autoridade, transação, conflito ou recuperação de erro |
| Rolar dados | Rolagem individual | Uma operação principal quando possível, com validação do servidor e histórico autorizado | Dados internos para cálculo, autorização, idempotência e publicação |
| Aplicar condição | Alteração efetiva | Atualizar apenas os dados afetados | Derivações mecânicas, restrições de integridade e sincronização |
| Passar turno | Combate ativo | Atualização granular e consistente para os receptores autorizados | Propagação obrigatória de rodada, iniciativa e estado derivado |
| Reabrir ficha | Cache válido, mesma identidade e revisão | Evitar refetch completo e reutilizar dados válidos | Expiração, reconexão, mudança de contexto ou conflito |
| Reabrir combate | Mesmo encontro, projeções autorizadas e válidas | Evitar refetch completo | Entrada em novo encontro, evento perdido ou revalidação necessária |
| Voltar a mapa já carregado | Mesma versão autorizada, bytes disponíveis | Zero novos corpos integrais de mídia | Mudança de versão, ausência de bytes após F5/evicção ou perda de acesso |
| Abrir card compacto | Variante adequada ou bytes autorizados disponíveis | Evitar corpo integral. Agrupar metadados de listas | Resolução necessária à ação, documentada com o perfil e os bytes |
| Renderizar novamente com dependências equivalentes | Mesmo estado relevante de rede | Zero novas operações atribuíveis ao render | Mudança real de dependência ou revalidação explícita |
| Girar a lanterna ou testar a visão no Tabletop | Mira por 10 segundos, com soltura ao final | Zero operações durante o giro. Uma gravação na soltura | Conflito ou nova tentativa |
| Mudar a data ou a hora da campanha | Sequência de cliques do mestre | Uma gravação por sequência, um aviso e uma leitura pequena por pessoa conectada. Abrir o calendário: zero | Conflito entre abas |
| Aplicar o ambiente da cena | Mestre escolhe período e clima e aplica | Prévia: zero. Uma gravação e um aviso por pessoa conectada, sem leitura nova e sem imagem. Chuva: zero, é desenhada no aparelho | Reconexão, conflito entre sessões do mestre |
| Publicar paredes, trocar modo de visão ou abrir porta | Cena ativa | Uma gravação, um aviso e uma leitura por pessoa conectada. Zero imagens | Reconexão e conflito entre mestres |

Uma operação principal descreve o comando do cliente no caminho do usuário. Leituras, escritas, invocações, SQL e distribuição de eventos continuam sendo contabilizados em suas próprias camadas. A forma de implementar e o orçamento dependem do domínio.

## Referências disponíveis

| Cenário | Evidência disponível | Escopo |
| --- | --- | --- |
| Navegação biblioteca → ficha → inventário do jogador | 4 leituras na primeira visita e 0 nas quatro revisitas da fixture | `scripts/bench-navigation-cache.mjs`, backend simulado e cache válido |
| Hidratação do elenco | 1 leitura de vínculos e 1 lote de originais para 6 vínculos/5 IDs. Repetição com cache válido sem leituras adicionais | `tests/query-cache.test.mjs`, contador no cliente simulado |
| Capa de cena e mapa em uso | Uma assinatura e um download integral sintético. Três mudanças de PV renderizadas sem novas operações de Storage | `tests/tabletop-ux.test.mjs`, composição local de componentes com Storage simulado |
| Alterar recurso em ficha | 0 releituras de ficha em 20 ações com revisão confirmada. Mediana de 31,2 ms no ensaio com atraso artificial de 20 ms por viagem | `scripts/bench-resource-path.mjs`, execução local. Tempo independente da latência hospedada |
| Rolagem manual ou de perícia | 2 chamadas ao adaptador de dados no caminho consolidado para cada tipo, além da autenticação interna | `scripts/bench-dice-latency.mjs`, fixture local. Chamadas ao adaptador são distintas dos comandos SQL internos |
| Retorno ao Bar Bode Rouco | No Preview, mestre e jogador fizeram, cada um, 1 download integral observado de 626 KB. Reentradas por mais de cinco minutos reaproveitaram a mídia. Outras requisições de aproximadamente 1,1 KB cada | [Relatório de Egress — homologação manual](../arquivo/RELATORIO_EGRESS_MESA_V2.md#aceite-da-homologação-manual). Observação por conta e por mapa |
| Sessão simulada de imagens | 93,21 MB original, 9,40 MB com as Fases A+B e 2,41 MB com persistência local quente | [Relatório de Egress](../arquivo/RELATORIO_EGRESS_MESA_V2.md). Valores somente de imagens nos cenários correspondentes |

As contagens verificadas pelas fixtures detectam regressões no roteiro medido. Metas de HTTP total, bytes e latência de ações com cobertura parcial ficam informativas até existir uma linha de base. A cobertura atual não mede produção por ação, fan-out real, latência por dispositivo ou bytes faturados.

## Linha de base da auditoria V3

Use `node scripts/bench-action-costs.mjs --check` para comparar o contrato do [adaptador local](NETWORK_BASELINE.json) com a referência. A [matriz](ACTION_NETWORK_COSTS.csv) distingue medição local, evidência parcial, estimativa e dado indisponível. Os números abaixo são por ação na fixture. Compare sempre o mesmo cenário.

| Cenário | Referência observada | O que investigar se mudar |
| --- | --- | --- |
| Ficha pessoal fria / quente / montagens concorrentes | 1 GET / 0 / 1 GET | Chave, deduplicação, revisão e expiração |
| Layout da ficha (`VITE_LAYOUT_FICHA`) | 1 GET pequeno ao abrir a ficha, em paralelo. 0 ao editar, arrastar ou mudar a largura. 1 RPC ao salvar | Gravação por movimento, releitura por aba, canal novo |
| Biblioteca, primeira leitura | 2 GET para jogador, 1 GET para mestre no helper | Projeções, duplicação e chamadas indiretas fora do helper |
| Elenco de 6 vínculos frio / quente | 2 GET com originais em lote / 0 | N+1 ou troca de chave |
| Alterar PV/PE/SAN pelo coordenador | 1 Edge, 0 releituras do cliente de ficha na confirmação normal | Regressão de reconciliação. Contabilizar REST, Auth e RPC internos separadamente |
| Rolar perícia no caminho consolidado | 1 Edge. 2 RPC e 1 Auth internos na fixture | Conservar autoridade, contexto e idempotência |
| Arrastar e soltar token | 0 durante o gesto. 1 RPC na soltura normal | Tratar conflito e reenvio idempotente em cenários próprios |
| Histórico com painel e ficha para mesmo escopo | 1 GET e 1 inscrição para o primeiro. 0 adicionais para outro consumidor do mesmo tamanho | Preservar regras de visibilidade e refresh de recuperação |
| Mapa sintético frio / quente | 1 consulta de versão + 1 assinatura + 1 GET frio. 1 consulta de versão e 0 binários quente | Manter autorização e versionamento |
| Catálogo integral de itens | 106 linhas e 70.859 B em SQL local | Separar mudanças de dados, forma do JSON e custo por detalhes |
| Encontro com 16 participantes, só mudar título | 37 linhas modificadas no SQL local | Débito registrado no backlog. O alvo é preservar composição e manter revisão |

O contrato controla regressões reproduzíveis dos componentes exercitados. Metas de tráfego real continuam orientativas. Uma correspondência local não fecha orçamento do navegador completo, Egress faturado, polling em segundo plano ou fan-out do servidor.

## Orçamentos medidos após a Fase 1

| Ação na fixture | Referência após a correção |
| --- | --- |
| Autosave após voltar ao estado confirmado | 0 PATCH, 0 B de corpos cliente e zero escrita disparada |
| Autosave efetivo de nome | 1 PATCH, 641 B de corpo recebido e 0 GET adicional |
| Conta, validação isolada ou gatilhos equivalentes simultâneos | 1 GET, 134 B de corpo no adaptador. A próxima consulta após o término volta a validar |
| Editar só o título, 16 participantes | 1 RPC de gravação, 1 atualização SQL e 0 inserções ou exclusões de composição |
| Reenviar título e composição equivalentes | 0 mutações SQL. Revisão preservada |

`node scripts/bench-low-egress-phase1.mjs` repete as comparações. As referências detalhadas estão em `phase1Comparison` da [linha de base](NETWORK_BASELINE.json). Os corpos de HTTP e JSON SQL têm escopos diferentes. Os valores são para a fixture e orientam regressões de desenvolvimento.

## Orçamentos medidos após a Fase 2

| Ação na fixture | Referência após a correção | Quando pode haver leitura adicional |
| --- | --- | --- |
| Abrir ficha ou Meus Itens com catálogo fechado | 0 GET do catálogo oficial de itens. O custo do inventário segue seu fluxo próprio | Abertura explícita da subaba Itens |
| Itens, busca, filtro e dez detalhes | 1 GET e 67.948 B de JSON para 106 linhas a frio. 0 GET para busca, para os detalhes e na revisita quente | Catálogo stale na entrada da subaba ou revalidação explícita |
| Criaturas, visíveis ao mestre | 1 GET projetado da aba, sem fichas integrais ou segredos. 0 GET na revisita válida | Invalidação granular ou expiração. Duplicar lê a ficha-alvo autorizada |
| Abrir segredo de criatura | 1 GET projetado por editor efetivamente aberto e 0 para os fechados | Nova montagem exige autorização e versão atuais |
| Tabletop ↔ lista de NPCs simples | 1 GET de NPCs compartilhado no mesmo escopo válido. O lote de metadados de imagens continua independente | Mutação, expiração ou recuperação autorizada do Tabletop |
| Seletor de NPC com ficha | 0 GET enquanto fechado. Aberto, 0 GET adicional com Biblioteca pessoal fresca ou 1 GET de `id,name` | Montagem nova com cache pessoal vencido, ausente ou invalidado |
| Elenco, ficha e combate | Elenco mecânico usa 2 GETs agrupados, com 0 em revisita válida. Ficha individual usa 1 GET a frio. Remontar combate mantém 1 RPC autorizada | A consulta de participantes por RPC tem orçamento próprio. Revalidações de mecânicas seguem seus contratos |

`node scripts/bench-low-egress-phase2.mjs` confere os cenários a frio e a quente. A [linha de base](NETWORK_BASELINE.json) registra HTTP, RPC, SQL, linhas, JSON, Base64, transferência observável e cache por papel e população. Os números são metas locais para regressões de desenvolvimento. Para Egress de cobrança, a fonte segue sendo a medição do provedor no período autorizado.

## Orçamentos medidos após a Fase 3

| Ação na fixture | Referência após a correção | Condição de reconsulta |
| --- | --- | --- |
| Aviso de cena tardio | 0 GET adicional por cliente quando a revisão já foi confirmada sob RLS. Na troca com seis clientes, 6 releituras e 2.773 B de corpos evitados | Revisão nova ou desconhecida, evento incompleto, aviso da campanha ou recuperação |
| Abrir, voltar e recuperar a sessão do Tabletop | Entrada e reinscrição mantêm leitura autorizada. Foco, online e reconexão próximos usam o mesmo grupo de 100 ms | Nova montagem, perda de eventos ou mudança de permissões |
| Alterar estado visual de um token entre 16 | 1 PATCH autorizado e 0 GET da lista inteira para confirmar. Corpo de 412 B no cenário | Inserção ou operação que não confirme a linha aplicável, revisão concorrente ou evento incompleto |
| Mover token | 0 chamadas no gesto, 1 RPC na soltura e 0 novas escritas no reenvio idempotente | Revisão concorrente exige reconciliação |
| Limpeza de mídia | Dois gatilhos concorrentes por cliente e escopo compartilham 1 listagem. Fila vazia encerra a operação. Edição sem retirar mapa ou capa faz 0 listagens | Operação que enfileira mídia durante a limpeza pede reconsulta. Recovery em nova entrada ou retorno online continua |
| Repouso estabilizado | 1 GET de conta a cada 60 s por aba. Heartbeat padrão de 25 s por socket conectado | Renovação Auth, foco, reconexão e throttling têm comportamento próprio |

A comparação dirigida usa `node scripts/bench-low-egress-phase3.mjs`. As entregas e bytes WebSocket de dados ficaram iguais nos cenários comparáveis. O ganho foi observado nos GETs e nas chamadas de manutenção. Os números da [linha de base](NETWORK_BASELINE.json) separam corpos HTTP, quadros locais, SQL, projeções de tempo virtual e Egress faturado.

## Orçamentos medidos após a Fase 4

| Ação na fixture | Referência após a correção | Proteção conservada |
| --- | --- | --- |
| Alterar PV, PE ou SAN de ficha própria | 1 Edge, 0 REST internos, 2 RPCs e 1 Auth. Antes eram 3 REST e 1 RPC, com o mesmo Auth | Autorização no contexto e na escrita. Revisão, cálculo no servidor e histórico confirmado |
| Contexto de recurso de NPC da própria campanha | 1 RPC de contexto. No SQL local, 4 → 1 comandos de topo e 4 scans nos dois caminhos | Mestre da campanha ou vínculo autorizado, conforme o alvo. Inventário limitado com falha ao exceder |
| Reenviar uma rolagem confirmada | 1 RPC de contexto e 1 Auth. 1.184 B de resposta interna no cenário | Mesma conta atual e mesmo hash de comando. Reenvio válido faz 0 escritas |
| Iniciar combate de 16 participantes | 1 Edge, 2 RPCs e 1 Auth. 36.082 B de JSON SQL no contexto e 322 scans na confirmação | Reserva, revisões, hash de inventário, autorização e resultados mecânicos |
| Reconhecer comando de equipamento já gravado | 1 leitura projetada de `request_hash`, 85 B de JSON na fixture | Histórico e conflitos por hash preservados |
| Validar conta no repouso | 1 GET a cada 60 s por aba autenticada. 1.440 GETs em seis abas em quatro horas virtuais | Leitura em voo compartilhada na mesma credencial. Revalidação independente do refresh Auth |

`node scripts/bench-low-egress-phase4.mjs` reproduz o comparativo em adaptador local e PGlite. A [linha de base](NETWORK_BASELINE.json) diferencia corpos do navegador, tráfego interno, SQL, mutações publicadas e latência local. Os valores orientam regressões. A cobrança é medida no provedor em janela autorizada.

## Orçamentos consolidados após a Fase 5

Cada sessão usa um mestre e cinco jogadores por quatro horas virtuais. As referências abaixo preservam as definições e o escopo de cada amostra. Servem para detectar regressões de desenvolvimento.

| Roteiro local | HTTP ativo | Corpos HTTP e frames locais sem mídia | Referência de mídia |
| --- | ---: | ---: | --- |
| Investigação | 201 | 434.063 B | Parcela histórica comparável de 9.398.820 B por passagem fria padrão |
| Combate, 16 participantes | 437 | 366.280 B | Parcela histórica comparável de 9.398.820 B por passagem fria padrão |
| Sessão intensa | 759 | 1.188.243 B | Parcela histórica de 9.398.820 B por passagem. Projeção conservadora usa duas |
| Segunda sessão, dados ativos | 157 | 212.143 B | Ensaio próprio com 2 mapas e 6 perfis, 6.984.600 B desligada ou 0 B ligada na reabertura |
| Repouso estabilizado | 1.440 GETs em seis abas | 192.960 B de corpos e 3.456 tentativas de heartbeat, bytes de controle indisponíveis | Nenhum mapa no roteiro de repouso |

No controle de dois mapas elegíveis e seis perfis, uma primeira visita exige 12 corpos e 12 assinaturas, com 12 hits em memória durante o mesmo processo. A reabertura com persistência elegível tem 12 hits em disco, zero corpos e zero assinaturas. Ambas mantêm 24 autorizações e 24 verificações de metadados no adaptador. Segredos, versão e identidade atual são requisitos dos testes. O modo desligado exclui a leitura persistente. O contrato permanente cobre esses caminhos com testes de pool e de IndexedDB nativo.

Execute `node scripts/bench-low-egress-phase5.mjs` para regenerar os números. Corpos HTTP, JSON decodificado, recorte gzip e frames têm colunas próprias. Egress faturado e wire integral exigem medição específica. [Relatório final](../arquivo/RELATORIO_FINAL_MESA_LOW_EGRESS.md) · [Linha de base](NETWORK_BASELINE.json)

## Mural de Investigação

Medido na bancada local com 5 pessoas e 100 cartões. Corpos sem compressão, sem cobrança do provedor.

| Ação | Orçamento | Medido |
| --- | --- | ---: |
| Primeira abertura | Até 6 HTTP e 1 MB por pessoa | 4 a 5 HTTP, 843 a 861 kB |
| Mural parado | 0 HTTP | 0 HTTP em 15 s |
| Uma edição | 1 HTTP e 1 mensagem por pessoa conectada | 1 HTTP, 426 B recebidos, 5 mensagens com 5,1 kB no total |
| Reconexão | 1 leitura só da diferença | 1 HTTP, 429 B |
| Troca de cena no Tabletop | 0 consultas do mural | 0 |
| Edição no mural | 0 requisições do Tabletop | 0 em 10 edições |
| Pôr documento do acervo na mesa | 3 HTTP, sem reenviar arquivo | Contado no código |
| Jogador envia imagem | Só WebP reduzido no navegador, 1 gravação e 1 leitura além do envio | Contado no código |
| Abrir a gaveta do acervo | 3 leituras e miniaturas; a gaveta não faz consulta periódica | Contado no código |

`node scripts/mural-lab/stress.mjs 100 150` refaz a medição. [Relatório do mural](../MURAL_DE_INVESTIGACAO.md)

## Como medir e revisar

Na Fase C2, `node scripts/bench-private-images-c2.mjs` compara seis perfis locais com a mesma navegação. A partir da segunda sessão, o roteiro mediu **6.205.384 B → 1.447.000 B** em imagens e **106 → 106** requisições do adaptador. O fluxo trocou 33 assinaturas por 33 verificações do vínculo sob RLS. Na carga fria, a expansão acrescentou essas 33 verificações sem download extra. Os números excluem tráfego público, WebSocket, headers HTTP e cobrança do Supabase. [Relatório da Fase C2](../arquivo/RELATORIO_FINAL_MESA_LOW_EGRESS.md#35-fase-c2-expansão-controlada)

1. Identifique ação, papel, versão do código, dados, dispositivo, conexões e estado de cache. Isole a ação e registre também o repouso. Considere primeira visita, repetição, expiração, F5, reconexão, remontagem e retorno de foco quando forem relevantes.
2. Registre HTTP por método e destino, cancelamentos, retries, corpos e transferência observável. Registre Storage por metadados, assinatura, corpo integral ou parcial, upload e reuso. Um retorno com metadados autorizados e zero corpo integral cumpre a meta de reaproveitamento.
3. Registre separadamente REST/RPC do cliente, SQL e escritas no servidor, Edge Functions e Auth, eventos e bytes WebSocket, fan-out e refetches. Compare Egress de cobrança apenas quando a fonte e a janela de cobrança permitirem. Use a mesma unidade e o mesmo roteiro ao comparar.
4. Faça coletas pesadas em ambiente local com fixtures. Remova segredos, conteúdo privado, URLs assinadas e identificadores sensíveis antes de guardar evidência. Nunca rode carga em produção.
5. Registre cada exceção por ação com motivo, regra, cenário, custo observado e condição de revisão. Converta uma meta em alerta automatizado após medir uma linha de base repetível. Investigue aumentos e documente exceções justificadas. Falhas de autorização, privacidade e segurança bloqueiam a entrega.

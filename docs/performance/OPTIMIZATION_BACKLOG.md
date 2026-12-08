# MESA — Backlog de otimização de recursos

Auditoria de 02/12/2026. A ordem considera frequência, volume, risco e quanto já pôde ser comprovado. P0 exige desperdício significativo comprovado. A auditoria encontrou candidatos P1 a P3, com evidência local e alcance indicado na tabela. Os valores em bytes são de corpos ou JSON SQL de fixture. A franquia faturada depende de uma medição separada.

| Ordem | Prioridade | Evidência e frequência | Proposta e aceitação | Impacto possível | Risco e dependências |
| ---: | --- | --- | --- | --- | --- |
| 1 | P1 | **Autosave sem mudança.** O usuário pode editar e voltar ao valor inicial no mesmo ciclo. O coordenador enviou um PATCH de 534 B e recebeu 660 B no fixture. O UPDATE equivalente em PGlite alterou a ficha e uma projeção de equipe. MESA-E10. | Comparar a versão normalizada com a base da revisão antes de enfileirar o save. No retorno ao valor original, esperar zero PATCH e zero linhas modificadas. Repetir com rebase, edição durante envio, alterações sucessivas e recursos. | 1 PATCH, 534 B enviados, 660 B recebidos e 2 atualizações locais por ocorrência reproduzida. Frequência real pendente. | Baixo a médio. `sheet-write-coordinator.js`, testes de escrita e revisão. Frontend, sem migração ou Edge. Rollback por commit. |
| 2 | P1 | **Edição do título de combate.** `save_encounter_v2` removeu e reinseriu 2 equipes e 16 participantes e atualizou o encontro, com 221 scans na fixture. MESA-E07/E10 para a composição inalterada. | Comparar título e composição e preservar IDs e ordem. Uma edição de título deve tocar apenas o encontro e a sinalização indispensável. Validar edição real de equipes, token vinculado, lock, revisão e RLS. | Até 36 mutações de composição evitáveis por edição exclusiva de título na fixture. Egress do cliente indeterminado. | Médio. `EncounterPlanner.jsx`, RPC `save_encounter_v2`. Requer migração se a otimização for feita no servidor. Sem Edge nova. Rollback por versão compatível da RPC. |
| 3 | P1 | **Projeção de conta recorrente.** `reloadAccount` lê `managed_accounts.select('*')` no mount, a cada 60 s e no foco. No SQL local, a projeção de cinco campos incluindo nome exibido passou de 197 para 136 B. MESA-E04. | Confirmar consumidores de `account` e testar a projeção explícita. Preservar nome exibido, conta ativa, troca de senha, escopo e atualização de permissões. | 61 B de JSON SQL evitáveis por leitura equivalente. Até 87.840 B modelados em quatro horas para seis abas sem throttling. | Baixo. `AuthContext.jsx`, `Dashboard.jsx`, `Shell.jsx`, testes Auth. Sem migração ou Edge. Rollback por commit. |
| 4 | P1 | **Catálogo integral de itens.** SQL retorna 70.859 B para 106 registros no fixture. Apenas id e nome dariam 5.122 B. Consumo ocorre ao abrir frio. A UI usa regras, detalhes e configuração de itens. MESA-E04/E21 sob revisão do contrato. | Medir o menor resumo funcional e carregar detalhes por seleção ou em lote intencional. Considerar chunk estático sob demanda só para dados distribuíveis e se a comparação incluir a Vercel. Preservar pesquisa, filtro e aplicação de regras. | Diferença teórica máxima do ensaio de lista de 65.737 B por leitura, antes de carregar detalhes. Economia líquida depende do fluxo real. | Médio. `mesa-queries.js`, `OfficialItemCatalog.jsx`, catálogos e detalhes. Pode começar no frontend com projeções. Índice/migração somente com plano representativo. Rollback por commit/projeção. |
| 5 | P2 | **Conta no foco perto do polling.** Dois gatilhos convergem em `reloadAccount`, com contador de geração para resultado e sem compartilhamento da leitura em voo. A colisão real entre relógio e foco ainda precisa ser capturada. MESA-E06/E09 sob verificação. | Compartilhar apenas requisições de mesmo usuário e motivo compatível. Medir focos coincidentes, logout durante leitura, revogação e atualização explícita. Preservar prazo de revalidação. | Até 1 GET por colisão comprovada. Frequência e economia mensal indisponíveis. | Médio por segurança. `AuthContext.jsx`. Sem migração ou Edge. Rollback por commit. |
| 6 | P2 | **Elenco hidratado.** Seis vínculos usam duas leituras, sem N+1, e 7.094 B no corpo frio combinado. Uma superfície que usa apenas nome ou presença pode evitar a ficha integral. MESA-E05/E07/E21 sob revisão. | Reaproveitar a projeção leve já usada na Central para consumidores de resumo. Medir NPCs, escolhas de token, abas e painel. Preservar cálculo onde ficha integral é necessária. | Até 1 lote auxiliar no caminho que possa dispensar hidratação. Volume depende de fichas existentes. | Médio. `mesa-queries.js`, `campaign-character-links.js`, `TabletopPage.jsx`. Sem migração inicial. Rollback por commit. |
| 7 | P2 | **Confirmação de autosave com ficha integral.** `createCharacterRepository.save` retorna `select('*')` e o resultado alimenta a base do coordenador. No teste de retorno ao valor original, a resposta teve 660 B. Projeção do save efetivo exige medir normalizações. MESA-E13 sob revisão isolada. | Prototipar retorno mínimo com revisão e campos calculados alterados, mantendo reconciliação para conflito. O caminho atual preserva resposta autoritativa enquanto o contrato novo não for provado. | Até a diferença entre a ficha integral e o patch de confirmação, por save real. Valor mensal indisponível. | Médio a alto. `character-repository.js`, coordenador e triggers de ficha. Pode exigir RPC compatível. Rollback por commit ou versão de RPC. |
| 8 | P2 | **Avisos de cena, foco e reconexão.** No subsistema simulado, um aviso de cena tem 225 B de JSON injetado e produz 1 GET com 145 B de resposta. Quão frequentemente os avisos chegam duplicados ou junto de reconexões ainda precisa ser medido. MESA-E07/E12/E28 sob verificação. | Medir coalescência existente de 100 ms e reaproveitar a mesma revisão autorizada dentro da janela, com reconciliação completa após falha. Preservar revogação, troca e retorno à cena. | Até 1 GET por aviso redundante demonstrado e por receptor, sem reduzir validações obrigatórias. | Médio a alto. `tabletop-scene-sync.js`, `TabletopPage.jsx`, testes de ordenação/visibilidade. Evitar migração e Broadcast até provar ganho. Rollback por commit. |
| 9 | P2 | **Início de combate lê fichas de NPC.** `load_encounter_start_v2` retornou 44.877 B de JSON SQL para cálculo interno de 11 iniciativas automáticas no cenário de 16 participantes. O snapshot e hashes protegem concorrência. MESA-E04/E21 para estudo. | Comparar um contexto mínimo de iniciativa ou uma projeção calculada preservando resolver, efeitos, inventário, revisão e transação. Testar casos de NPC/criatura e confirmar p50/p95 junto do tamanho. | Limite absoluto de 44.877 B internos por início nesse fixture. Ganho real menor e sem equivalência direta de Egress ao navegador. | Alto. RPC SQL, `dice-roll/start-encounter.js`. Migração e possivelmente republicação da Edge existente. Rollback versionado de RPC e função. |
| 10 | P3 | **Rotinas de fundo de baixo volume.** A listagem de mídia pendente roda no mount do mestre e no evento `online`. A recuperação de exclusão consulta status quando o cache de pendências é insuficiente. Motivo funcional existe. MESA-E05/E09 sob verificação. | Medir fila vazia e não vazia e evitar apenas corridas ou chamadas equivalentes. Manter recuperação de falha de upload/exclusão e autonomia entre dispositivos. Separar as duas mudanças para medir. | Até 1 RPC ou invocação por duplicata provada. Sem estimativa de bytes. | Médio pelo risco de órfãos ou exclusão incompleta. `TabletopPage.jsx`, `tabletop-scene-sync.js`, `CampaignPage.jsx`. Sem mudanças de banco no primeiro teste. Rollback por commit. |

## Fases de implementação

1. **Desperdícios imediatos.** Itens 1 e 3. Exercitar alteração que volta ao valor inicial e conta em todos os papéis. Acompanhar corpos e escritas por cenário.
2. **Consultas e cache de dados.** Itens 4, 5 e 6. Medir frio, quente, expiração, foco e remontagem. Validar as dependências UI e a taxa de refetch, inclusive com cache inválido.
3. **Escritas e Realtime.** Itens 2, 7 e 8. Registrar comandos, linhas modificadas, payload e fan-out, com cenários de conflito, revogação, mestre/jogador e 16 participantes.
4. **Banco e Edge Functions.** Itens 9 e 10. Comparar contexto interno, latência e custo de manutenção. Migrar ou republicar somente quando a alteração exigir e após autorização separada.
5. **Validação.** Repetir a linha de base com fixture idêntica e comparar cenário integrado em ambiente isolado. Homologar perfis e dispositivo móvel com budget explícito. Revisar a [matriz](ACTION_NETWORK_COSTS.csv), a [linha de base](NETWORK_BASELINE.json) e os [orçamentos](NETWORK_BUDGETS.md).

Segurança, correção mecânica, revisão concorrente e qualidade visual são critérios de aceitação. A formulação de rollback acompanha cada implementação. Os itens de investigação podem ser encerrados quando medições demonstram que o custo é necessário.

## Situação após a Fase 1

| Itens | Estado local em 03/12/2026 |
| --- | --- |
| 1 e 7 | Autosave sem diferença suprimido e confirmação efetiva projetada. Validação de revisão e dados autoritativos preservados |
| 2 | Alteração exclusiva de título atualiza uma linha. A migração está preparada. Mudanças reais de composição usam a transação anterior |
| 3 e 5 | Projeção de conta com cinco campos e compartilhamento concorrente da verificação da mesma sessão. Leitura pós-troca de senha continua obrigatória |
| 4, 6, 8, 9 e 10 | Aguardam as próximas fases |

O [comparativo](../arquivo/RELATORIO_CONSUMO_MESA_V3.md#fase-1--correção-de-desperdícios-comprovados) registra a bancada, os riscos, o ponto de rollback e a migração pendente.

## Situação após a Fase 2

| Item | Estado local em 03/12/2026 |
| --- | --- |
| 4 | Catálogo consultado apenas na subaba ativa e projeção reduzida a 67.948 B. Busca, dez detalhes e retorno com cache válido usam os dados já carregados. Separar índice e detalhes deixou o cenário completo mais caro. Bundle estático aguarda comprovação de distribuição autorizada e comparação de custo total |
| 6 | Lista de criaturas projetada e segregada do elenco mecânico. Segredos passam a ser consultados na abertura. NPCs simples compartilham o resumo com o Tabletop. Seletor de fichas atribui pela mesma RPC e pode reaproveitar a Biblioteca pessoal. Controles de elenco, ficha, combate e iniciativa mantiveram as contagens |
| Miniaturas de tokens nos NPCs simples | Avaliação pontual de MESA-E21. Separar do lote inicial poupou bytes com poucos editores, mas elevou a transferência no cenário completo. Manter o lote até haver uma alternativa que conserve o custo de todos os fluxos |
| 8, 9 e 10 | Realtime, consultas internas de iniciativa e rotinas de fundo seguem para fases próprias |

A [comparação da Fase 2](../arquivo/RELATORIO_CONSUMO_MESA_V3.md#fase-2--consultas-cache-e-payloads) registra os treze cenários, os limites da bancada, a autorização e o ponto de restauração.

## Situação após a Fase 3

| Item | Estado local em 03/12/2026 |
| --- | --- |
| 8 | A leitura autorizada da cena cobre avisos tardios de revisões já vistas e preserva sinais de campanha e recuperação. Seis releituras removidas no replay de seis contas. Limites de entrega e latência hospedadas continuam pendentes |
| 10 | Limpeza de mídia em voo compartilhada por conta e cliente. Edição de cena sem retirada de mapa ou capa não consulta a fila. Operações que enfileiram mídia e recuperação após falha mantêm a verificação. A exclusão de campanha, os backups e a retenção conservam seu fluxo |
| Tokens | PATCH confirmado de estado visual, nome e imagem passa pelo atualizador granular. O ensaio de 16 tokens evitou uma leitura da lista e 7.093 B de corpo. Movimento e reenvio idempotente foram conferidos |
| Broadcast e abas | Os escopos atuais têm consumidores e requisitos de acesso distintos. O replay não justificou remover canais, migrar para Broadcast privado ou compartilhar validações entre abas |
| 9 | Otimização interna do início de combate e demais operações Edge segue para a Fase 4 |

A [comparação da Fase 3](../arquivo/RELATORIO_CONSUMO_MESA_V3.md#fase-3--realtime-revalidações-e-atividades-em-repouso) reúne os resultados antes e depois, os controles de fan-out e repouso, as limitações e a tag de rollback.

## Situação após a Fase 4

| Item | Estado local em 03/12/2026 |
| --- | --- |
| 9 | Contexto de iniciativa projetado para criaturas e validação em conjunto. No começo de combate misto com 16 participantes, JSON SQL 44.532 → 36.082 B e scans da confirmação 332 → 322. Resultados, escritas e publicação preservados |
| Recursos e equipamentos | Contexto de PV, PE e SAN em uma RPC. Reenvio de equipamento lê o hash. Leituras independentes na escrita e controle de revisão continuam obrigatórios |
| Rolagens | Reenvio ou expiração encerra antes de ler ficha e inventário. Resultado confirmado permanece inteiro no histórico. Ataques pagos e crítico mantêm transação, autoridade e revisão |
| 3 e 5 | Projeção e deduplicação da Fase 1 preservadas. O intervalo de 60 s permanece diante da falta de evidência de revogação equivalente com menos sondagens |
| Escritas sem alteração efetiva | Autosave e título da Fase 1 preservados. Suprimir atualização de recurso saturado fica condicionado à compatibilidade de revisão com frontend anterior e ao custo total de reconciliação |
| Índices | Os planos de inventário usam os dois índices de chave de ficha existentes. A amostra local não justifica novo índice |
| Publicação | Fase 1 antes da migração da Fase 4. Publicação posterior apenas de `game-action`. Compensação de SQL validada localmente, com rollback da Edge primeiro |

A [comparação da Fase 4](../arquivo/RELATORIO_CONSUMO_MESA_V3.md#fase-4--edge-functions-e-postgresql) encerra as correções prioritárias do V3. A linha hospedada, a experiência de sessão e o cache persistente ficam para homologação autorizada.

## Pendências verificadas na Fase 5

| Prioridade | Regra ou área | Evidência e condição de conclusão |
| --- | --- | --- |
| Antes de publicar | Homologação, E19 e E24 | Confirmar conta de mestre/jogador, visual, CORS, ficha, Realtime, permissões, desktop e mobile em Preview com flag desligada. Conferir saldo no painel antes de qualquer mídia |
| Antes de publicar | Banco, Edge e rollback | Conferir histórico e ambiente remoto autorizado. Publicar após as duas migrações e a Edge `game-action`. Registrar a URL imutável de `e7de81a` e preservar `ALLOWED_ORIGINS` |
| Próxima investigação comprovada | MESA-E10, recurso saturado | Comando válido de perda com PV 0 devolveu 0 → 0, com avanço de revisão e histórico. A ficha sofre uma atualização. Manter a trilha idempotente e estudar compatibilidade com consumidores que aguardam a próxima revisão antes de mudar o SQL |
| Depois da homologação básica | Persistência | Android/iOS, múltiplas abas, revogação, F5 e reabertura real. A flag de produção permanece desligada até homologação específica |
| Medir sob autorização | E16, latência e operações | Composição de encontro acrescenta 3 scans locais, e algumas amostras frias de catálogo/recurso aumentam latência. Medir p95 real, heap e conflitos com os fluxos necessários sem carga em produção |
| Conforme uso observado | E04, E05, E14, E15 e E21 | Catálogo agrupado, lote de NPCs com 98.304 B de Base64 na fixture e coleções grandes. Reavaliar se os fluxos simples ficarem comprovadamente mais caros, conservando licença, permissões e cenário completo |
| Conforme nova evidência | Repouso | 1.440 GETs de conta em quatro horas virtuais em seis abas preservam revogação. Avaliar alternativa só com equivalência comprovada, inclusive em volta de foco e reconexão |
| Conforme janela de medição | Egress e cobertura | Medir os caminhos ainda indisponíveis quando identificados e observar painel Supabase/Vercel após janela controlada. Latência hospedada, passagem de turno, custos de rituais e transferência integral continuam sem atribuição de custo |

[Consolidação e evidências](../arquivo/RELATORIO_FINAL_MESA_LOW_EGRESS.md) · [Matriz](ACTION_NETWORK_COSTS.csv)

## Retenção de ataques combinados

**Estado.** Manutenção separada, com preservação dos resultados existentes. A versão histórica `20261202120000` foi registrada somente por baseline com exceção aprovada em 04/12/2026. O registro não certifica a execução integral do SQL histórico. Os **91 ataques combinados**, seus tombstones e os cinco ponteiros de mídia da ficha legada permaneceram intactos na publicação do backend. A correção futura deve manter o conjunto protegido contra expiração indevida.

- **Causa e efeito funcional.** O handler omite `isCritical` para o ataque que já contém dano combinado. A comparação da função de retenção retorna `NULL`, e o resultado não expira no limite esperado. Os 91 comandos têm tombstones com hashes correspondentes, preservando a proteção contra reenvio. O resultado de jogo continua íntegro e disponível às leituras autorizadas.
- **Armazenamento e Egress.** O recorte tem 121.568 B de tamanho composto das linhas. Em medida separada, os valores `result` somam 102.906 B. Os números não incluem o custo físico completo de índices, TOAST e páginas. A representação completa como JSON soma 270.473 B, uma referência para uma leitura integral eventual. A interface consulta o histórico com limite, cinco por padrão, e nenhum aumento de Egress foi medido.
- **Correção preparada e risco de expiração.** A proposta altera só o ramo provado de ataques combinados com tombstone correspondente. Ela foi testada localmente e continuou fora de produção. Se ativada na forma atual, a próxima rolagem no mesmo escopo pode expirar resultados existentes. A futura migração independente precisa acrescentar e testar a proteção explícita do conjunto preservado antes da autorização de execução.
- **Limite do rollback.** A compensação restaura a definição anterior da função de retenção. Recuperar resultados já expirados exigiria um plano de dados com cópia verificável e checagem de referências e idempotência. A aprovação do histórico por baseline não autoriza a ativação do SQL nem a expiração dos 91 resultados.

O SQL corretivo, a compensação e o teste da proposta permanecem como rascunhos locais da manutenção de retenção. [Evidência e baseline registrada](../arquivo/RELATORIO_RECONCILIACAO_MIGRACOES.md#conclusão-do-histórico-e-do-backend)

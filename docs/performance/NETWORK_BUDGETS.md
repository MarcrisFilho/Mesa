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

Uma operação principal descreve o comando do cliente no caminho do usuário. Leituras, escritas, invocações, SQL e distribuição de eventos continuam sendo contabilizados em suas próprias camadas. A forma de implementar e o orçamento dependem do domínio.

## Referências disponíveis

| Cenário | Evidência disponível | Escopo |
| --- | --- | --- |
| Navegação biblioteca → ficha → inventário do jogador | 4 leituras na primeira visita e 0 nas quatro revisitas da fixture | `scripts/bench-navigation-cache.mjs`, backend simulado e cache válido |
| Hidratação do elenco | 1 leitura de vínculos e 1 lote de originais para 6 vínculos/5 IDs. Repetição com cache válido sem leituras adicionais | `tests/query-cache.test.mjs`, contador no cliente simulado |
| Capa de cena e mapa em uso | Uma assinatura e um download integral sintético. Três mudanças de PV renderizadas sem novas operações de Storage | `tests/tabletop-ux.test.mjs`, composição local de componentes com Storage simulado |
| Alterar recurso em ficha | 0 releituras de ficha em 20 ações com revisão confirmada. Mediana de 31,2 ms no ensaio com atraso artificial de 20 ms por viagem | `scripts/bench-resource-path.mjs`, execução local. Tempo independente da latência hospedada |
| Rolagem manual ou de perícia | 2 chamadas ao adaptador de dados no caminho consolidado para cada tipo, além da autenticação interna | `scripts/bench-dice-latency.mjs`, fixture local. Chamadas ao adaptador são distintas dos comandos SQL internos |
| Retorno ao Bar Bode Rouco | No Preview, mestre e jogador fizeram, cada um, 1 download integral observado de 626 KB. Reentradas por mais de cinco minutos reaproveitaram a mídia. Outras requisições de aproximadamente 1,1 KB cada | [Relatório de Egress — homologação manual](../../RELATORIO_EGRESS_MESA_V2.md#aceite-da-homologação-manual). Observação por conta e por mapa |
| Sessão simulada de imagens | 93,21 MB original, 9,40 MB com as Fases A+B e 2,41 MB com persistência local quente | [Relatório de Egress](../../RELATORIO_EGRESS_MESA_V2.md). Valores somente de imagens nos cenários correspondentes |

As contagens verificadas pelas fixtures detectam regressões no roteiro medido. Metas de HTTP total, bytes e latência de ações com cobertura parcial ficam informativas até existir uma linha de base. A cobertura atual não mede produção por ação, fan-out real, latência por dispositivo ou bytes faturados.

## Como medir e revisar

1. Identifique ação, papel, versão do código, dados, dispositivo, conexões e estado de cache. Isole a ação e registre também o repouso. Considere primeira visita, repetição, expiração, F5, reconexão, remontagem e retorno de foco quando forem relevantes.
2. Registre HTTP por método e destino, cancelamentos, retries, corpos e transferência observável. Registre Storage por metadados, assinatura, corpo integral ou parcial, upload e reuso. Um retorno com metadados autorizados e zero corpo integral cumpre a meta de reaproveitamento.
3. Registre separadamente REST/RPC do cliente, SQL e escritas no servidor, Edge Functions e Auth, eventos e bytes WebSocket, fan-out e refetches. Compare Egress de cobrança apenas quando a fonte e a janela de cobrança permitirem. Use a mesma unidade e o mesmo roteiro ao comparar.
4. Faça coletas pesadas em ambiente local com fixtures. Remova segredos, conteúdo privado, URLs assinadas e identificadores sensíveis antes de guardar evidência. Nunca rode carga em produção.
5. Registre cada exceção por ação com motivo, regra, cenário, custo observado e condição de revisão. Converta uma meta em alerta automatizado após medir uma linha de base repetível. Investigue aumentos e documente exceções justificadas. Falhas de autorização, privacidade e segurança bloqueiam a entrega.

# MESA LOW EGRESS — Checklist de implementação

Use este checklist para qualquer alteração em rede, banco, Storage, Realtime, autenticação ou Edge Functions. Consulte a [política](MESA_LOW_EGRESS.md) e os [orçamentos por ação](NETWORK_BUDGETS.md) antes de implementar.

## Antes de implementar

1. Quais dados são necessários para a ação?
2. Esses dados já existem no frontend?
3. Existe um cache apropriado, autorizado e versionado?
4. Será necessário consultar o banco?
5. Quais colunas precisam retornar?
6. Quantas requisições cliente e servidor devem ocorrer?
7. Haverá download de imagens?
8. Há uma miniatura adequada à finalidade?
9. Haverá inscrições Realtime adicionais?
10. Quantos usuários poderão receber cada evento?
11. Haverá gravações redundantes ou riscos de duplicação?
12. Qual é a estratégia de invalidação?
13. Como preservar a autorização em cada camada?
14. Como verificar regressões?
15. Qual é o impacto previsto no Egress e qual evidência permite estimá-lo?

## Durante a implementação

- [ ] Reutilizar hooks, serviços, cache ou resolvedor de mídia existentes.
- [ ] Preservar RLS, filtros, papéis e autoridade do servidor. Conferir isolamento em troca de conta, logout e revogação.
- [ ] Projetar só os campos necessários, agrupar consultas, deduplicar Promises e carregar abas fechadas apenas quando houver necessidade demonstrável.
- [ ] Avaliar TTL, dependências e gatilhos de refetch por domínio. Invalidar a chave e o contexto afetados.
- [ ] Agrupar alterações compatíveis, suprimir valores idênticos e proteger revisões, duplicação, ordem causal e retries.
- [ ] Processar imagens pelo perfil adequado, preservar qualidade e integridade, usar miniaturas e carregar mapas e variantes sob demanda.
- [ ] Rever emissão, projeção, filtros, reutilização, cleanup e reconexão dos canais Realtime.
- [ ] Confirmar validações internas, payloads, retries e respostas de Edge Functions e Auth. Preservar verificações de conta.
- [ ] Registrar necessidade e custo de exceções. Manter segredos e dados privados fora de logs e evidências.
- [ ] Quando persistir mídia, confirmar o vínculo preciso sob RLS e a versão atual antes de reutilizar bytes. Conferir revogação, descarte, contadores locais e o fallback com a expansão desligada.

## Testes de regressão

As fixtures de rede abaixo executam chamadas simuladas e mantêm contadores diretamente nos testes. A suíte padrão `npm test` já inclui esses arquivos. Use `node --test` com os caminhos relevantes para uma iteração rápida. Repita o benchmark de navegação, recursos ou rolagem quando o fluxo correspondente mudar. Benchmarks artificiais devem ser comparados entre execuções equivalentes.

| Regressão | Verificação existente |
| --- | --- |
| Downloads duplicados, imagem integral em card compacto, reutilização sem autorização | [Pool binário](../../tests/private-image-memory.test.mjs), [resolução de mídia](../../tests/private-image-cache.test.mjs) e [persistência](../../tests/private-image-persistence.test.mjs) |
| Refetch de ficha, N+1 e invalidação global indevida | [Cache de consultas](../../tests/query-cache.test.mjs). Conta leituras simultâneas e lotes de elenco e verifica que revogar acesso de uma campanha preserva caches não relacionados |
| Carregamento de mapa inativo e recarregamento após mudanças mecânicas ou renderizações equivalentes | [Componentes de Tabletop](../../tests/tabletop-ux.test.mjs) e [sincronização de cenas](../../tests/tabletop-scene-sync.test.mjs). Isola lista de cenas e mapa, usa Storage simulado e observa chamadas e Object URL |
| Inscrições Realtime duplicadas ou abandonadas | [Histórico compartilhado e cleanup](../../tests/roll-history.test.mjs) e [assinatura de cenas](../../tests/tabletop-scene-sync.test.mjs) |
| Upload fora dos perfis ou referência trocada após falha | [Integração de upload](../../tests/image-upload-integration.test.mjs) e [processamento de imagens](../../tests/image-processing.test.mjs) |
| Alteração pequena que recarrega ficha ou escreve várias vezes indevidamente | [Coordenador de ficha](../../tests/sheet-write-coordinator.test.mjs), [cache de equipe](../../tests/campaign-team-cache.test.mjs) e [movimento de token](../../tests/tabletop-token-motion.test.mjs) |

Esses testes cobrem os caminhos descritos em isolamento. Para medir com navegador e backend integrados, use ambiente local, dados sintéticos e exporte métricas sem dados privados. Amplie a cobertura conforme novos fluxos ou a auditoria revelem lacunas. Falhas de segurança são bloqueantes. Metas ainda não medidas orientam revisão sem impor falhas automáticas.

## Antes de entregar

- [ ] Repetir cenário comparável antes/depois. Cobrir papéis, cache e condições de recuperação relevantes.
- [ ] Documentar efeito indireto nos demais usuários e custo de revalidações obrigatórias.
- [ ] Executar os testes aplicáveis, `npm test`, `npm run build` e `git diff --check` conforme a natureza da alteração.
- [ ] Registrar a origem dos números, exceções e o rollback aplicável.
- [ ] Acrescentar **Impacto de recursos** ao resumo da entrega.

### Impacto de recursos

Use o bloco abaixo para registrar a diferença observada. Indique os campos medidos parcialmente e a fonte dos resultados. Para mudanças que não afetam rede, use uma linha informando que a alteração não modifica o comportamento de rede.

| Campo | O que registrar |
| --- | --- |
| Cenário e evidência | Roteiro, papéis, cache, fixture ou fonte, versões anterior e atual |
| Requisições e leituras | Requisições adicionadas/removidas, REST/RPC, SQL observável e leituras internas |
| Escritas e funções | Operações de escrita, invocações Edge e chamadas internas |
| Realtime | Eventos enviados/recebidos, fan-out, bytes, refetches e mudanças de canal |
| Transferência | Bytes de imagem, bytes de JSON, transferência HTTP e camada de cada métrica |
| Cache | Cache utilizado, deduplicação, invalidação e revalidação |
| Testes e regressões | Resultados, regressões justificadas e condição de revisão de exceções |

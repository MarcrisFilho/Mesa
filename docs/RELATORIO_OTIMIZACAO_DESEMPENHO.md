# MESA — relatório consolidado das quatro etapas

Medições locais em 16/11/2026. O código ainda não foi publicado. Nenhuma migration foi executada em produção.

## Alterações

1. **Servidor e recursos:** ações de PV, PE e SAN são exibidas imediatamente e confirmadas por comando idempotente e RPC transacional, com revisão para conflito. As Edge Functions `game-action` e `dice-roll` executam leituras independentes em paralelo. Atualizações Realtime aplicam campos de recursos sem reler a ficha inteira.
2. **Cache e cálculos:** TanStack Query concentra fichas, campanhas, inventários, biblioteca e catálogos com validade por tipo. As chaves incluem a identidade e o papel; logout e perda de acesso removem dados privados. Realtime atualiza o cache com guarda de revisão. Assinaturas de dependências evitam recálculos mecânicos sem reutilizar resultados aleatórios.
3. **Imagens:** novos uploads geram WebP quando apropriado e miniaturas para retratos, cards e tokens; mapas preservam a resolução. URLs assinadas e metadados são deduplicados por usuário e validade. Imagens antigas continuam usando o original. Listas históricas e seleção de tokens omitem `thumbnail_data` até a imagem ser necessária; não há assinatura Realtime de `media_assets`.
4. **Renderização:** rotas e serviços privados carregam sob demanda. O React Profiler isolou a árvore do mapa como custo de renderização; mapa e tokens usam memoização seletiva. Arrasto de token e pan usam `requestAnimationFrame` e transformações CSS, com um comando de movimento ao soltar. Eventos de token, histórico, ficha e recursos alteram as linhas afetadas; foco, reconexão e troca de cena reconciliam com o servidor. A checagem periódica de notificações foi removida.

## Medições antes → depois

| Cenário local | Antes | Depois | Método |
| --- | ---: | ---: | --- |
| Confirmação de recurso | 61,86 ms; 20 releituras/20 ações | 31,15 ms; 0 releituras/20 ações | 20 amostras, 20 ms por viagem simulada |
| Edge Function de recurso | 157,08 ms | 94,95 ms | mediana de 10 chamadas com cliente simulado |
| Edge Function de rolagem manual | 125,56 ms | 95,04 ms | mediana de 10 chamadas com cliente simulado |
| Navegação repetida, cinco visitas | 20 leituras; 92,75–95,15 ms por visita | 3 leituras; 0,05–0,15 ms nas quatro revisitas | 25 ms por leitura simulada |
| Seis URLs de imagens já visitadas | 6 solicitações; 31,97 ms | 0 solicitações; 0,09 ms | assinaturas simuladas com 25 ms |
| Capa de exemplo, arquivo completo → miniatura | 393.118 B; decodificação 45,55 ms | 37.450 B; decodificação 4,46 ms | Pillow local, medianas de nove decodificações |
| Token de exemplo, PNG completo → WebP e miniatura | 84.745 B | 21.622 B completo; 10.014 B miniatura | Pillow local; transparência preservada |
| 20 mudanças de recurso, árvore de 40 tokens | 16,89 ms de renderização | 0,07 ms | React Profiler isolado, `actualDuration` total |
| Maior arquivo JS de produção | 977,79 KB | 228,75 KB | builds Vite antes/depois; entrada final 19,63 KB |

Os números de rede acima usam atrasos artificiais e não representam latência regional, cold start, tempo de banco em produção nem sincronização entre dispositivos. O conjunto inicial de arquivos JS ainda soma cerca de 511 KB sem compressão, embora a entrada tenha 19,63 KB e cada chunk fique abaixo de 229 KB. As metas de 100/500 ms dependem de medição com usuários reais na região de publicação.

Os filtros principais já têm índices para personagens por dono e campanha, tokens por cena, estado da equipe por campanha, ações e rolagens por escopo e data, e imagens por proprietário/campanha. As políticas RLS foram exercitadas nos testes locais. Não foi criado índice sem um `EXPLAIN (ANALYZE, BUFFERS)` de uma instância representativa; latência entre regiões e cold starts também exigem amostragem no ambiente publicado.

## Verificação

- `npm test`: 293 testes aprovados.
- `npm run build`: aprovado; nenhum chunk acima de 500 KB.
- Teste local com um mestre e quatro jogadores: quatro movimentos idempotentes, doze alterações de PV/PE/SAN, quatro rolagens registradas, troca de cena e recusa de movimento alheio. As ações são iniciadas concorrentemente, mas a única conexão PGlite serializa as transações. Não equivale a cinco navegadores ou dispositivos simultâneos.
- `git diff --check`: sem erros de whitespace.

## Publicação necessária, ainda não executada

1. Fazer backup e validar em staging as migrations incrementais, nesta ordem: `20261130120000_personal_sheet_realtime.sql` e `20261201120000_private_image_thumbnails.sql`. A primeira inclui `characters` na publicação Realtime existente; a segunda adiciona `thumbnail_data` ao catálogo privado. Nenhuma altera os arquivos de imagem já armazenados.
2. Publicar as Edge Functions alteradas `game-action` e `dice-roll`, preservando as variáveis e os controles de autenticação existentes.
3. Publicar o front-end gerado por `npm run build` após as migrations e funções.
4. Em staging, repetir o fluxo em cinco navegadores autenticados (mestre e quatro jogadores), medir p50/p95 de resposta visual, propagação Realtime e confirmação de rolagem, incluindo reconexão, movimento, troca de cena e PV/PE/SAN. Conferir RLS de fichas, cenas e imagens. Repetir a verificação após publicar.

Nenhum commit, push, deploy ou migration de produção foi realizado.

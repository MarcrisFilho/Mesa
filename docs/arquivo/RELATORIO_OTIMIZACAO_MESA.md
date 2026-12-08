# MESA — Auditoria de performance, armazenamento e consumo do Supabase

25 de novembro de 2026 • Revisão auditada `777442b` • React, Vite, Supabase e Vercel

## 1. Resumo executivo

O painel informado mostra **3,26 GB de egress não cacheado**, equivalentes a **65,2% de 5 GB**, com **1,74 GB** disponíveis no ciclo pela aritmética dos valores exibidos. O inventário autorizado encontrou **92 objetos e 55.274.469 B** no único bucket do projeto. Armazenamento mede objetos guardados. Egress acumula transferências ao longo do ciclo. Sete contas cadastradas não informam quantas abas, sessões, downloads ou reconexões ocorreram. A parcela dos 3,26 GB atribuível a cada serviço ainda depende do painel.

Os primeiros alvos são **reutilizar os mapas já autorizados durante trocas de cena**, **evitar o download de retratos legados inteiros quando o card precisa de uma miniatura** e **reduzir refetches do Tabletop, da Central e do histórico de rolagens**. O único mapa vinculado medido tem **3.125.177 B**. Um download dele por dispositivo numa mesa com cinco participantes serve **15,63 MB** só de imagem. Os 18 retratos pessoais somam **21,13 MB** e dez deles não têm miniatura cadastrada. A lista de Criações também dispara uma consulta de metadados por card, inclusive fora da área visível.

O arraste dos tokens já atualiza a tela localmente e grava no fim do gesto. O foco de economia em Realtime é reduzir leituras em consequência dos eventos, conservar a sincronização e resolver a colisão identificada quando dois painéis de dados da mesma campanha se inscrevem no mesmo tópico. O volume físico atual também favorece otimizar o Supabase antes de considerar R2.

**Escopo executado.** Leitura do código e da documentação, nove chamadas de inventário por metadados no projeto vinculado e experimentos locais. Nenhum objeto de produção foi baixado. O relatório é o único arquivo de trabalho criado no repositório.

## 2. Arquitetura e origem do consumo

| Camada | Uso no MESA | Unidade e efeito |
| --- | --- | --- |
| Storage `mesa-images` | Arquivos raster privados, caminho gerado por asset, acesso por RLS e URL assinada | Bytes físicos retidos e bytes de cada transferência de objeto. Um objeto de 3 MB pode gerar centenas de MB de egress com reutilização em URLs novas. |
| PostgreSQL/PostgREST | Fichas e Criações em JSON, inventário, campanhas, cenas, tokens, ações e `media_assets.thumbnail_data` | Tamanho das tabelas, TOAST e índices constitui o tamanho do banco. Respostas REST, inclusive miniaturas em Base64, alimentam o egress do serviço. |
| Realtime | Postgres Changes para fichas, equipe, cenas, tokens, rolagens e notificações | Conexões e entregas contam separadamente. Um evento pode alcançar vários clientes e disparar GETs REST que aparecem na linha de Database Egress. |
| Edge Functions e Auth | Login privado, ações de recurso, rolagens, progressão e exclusão de campanha | Invocações e bytes. Leituras feitas pelas funções ao PostgREST podem aparecer como Database Egress conforme a atribuição do painel. |
| Vercel | Frontend Vite, CSS, fontes de interface referenciadas e arquivos em `public/` | Tráfego estático do frontend. O mural `public/assets/backgrounds/ordem-paranormal-mural.webp`, referenciado em `src/theme.css`, tem **21.058.857 B** no repositório. Ele merece medição à parte no Vercel e não corresponde aos objetos inventariados no Supabase. |

O Free documenta **5 GB cacheados e 5 GB não cacheados independentemente**, **1 GB de Storage**, **500 MB de banco por projeto**, **2 milhões de mensagens Realtime**, **200 conexões de pico** e **500 mil invocações de Edge Functions**. O uso de egress é acumulado no ciclo da organização e o painel pode somar outros projetos e branches. As cotas de mensagens, Storage e banco são indicadores distintos. [Supabase Billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Supabase Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress) · [Storage Egress](https://supabase.com/docs/guides/storage/serving/bandwidth)

## 3. Auditoria de imagens e inventário hospedado

O bucket privado aceita PNG, JPEG e WebP, com máximo de **5 MiB por objeto**. O editor aceita origem de até **32 MiB**, **24 MP** e **12.000 px por lado** antes do enquadramento. Os limites específicos do aplicativo e do bucket são mais restritivos que o teto global do Free. Downloads passam por `media_assets`, políticas RLS e assinatura, ou pela miniatura retornada pelo REST. O catálogo guarda tamanho, formato, visibilidade, vínculo e caminho. O upload usa `upsert:false`. [Limites de upload do Supabase](https://supabase.com/docs/guides/storage/uploads/file-limits)

| Categoria | Pipeline atual para novos arquivos | Pontos de atenção |
| --- | --- | --- |
| Mapas | Lado de 100 a 8.192 px, até 16 MP e 5 MiB. Mantém o arquivo de origem se dimensões e bytes já couberem. Se precisar reexportar, tenta primeiro PNG e encerra no primeiro formato válido, com alternativas WebP .92/.85/.78. Sem miniatura. | Um PNG grande dentro do limite tende a continuar PNG. O canvas de enquadramento não garante que ocorra compressão. O mapa em cena usa o original com prioridade alta. |
| Tokens de personagem, criatura, NPC e instância livre | Editor comum de até 512 × 512 em enquadramento quadrado com transparência. Compara PNG com o primeiro WebP válido e aceita PNG se ficar até 10% acima do WebP. Miniatura WebP com maior lado de até 320 px. | Tokens automáticos referenciam originais ou galeria. NPC pode usar o mesmo asset do retrato. Token direto de campanha pode ser reutilizável. O mapa monta todas as imagens dos tokens autorizados da cena em modo eager, inclusive fora do campo de visão. |
| Retratos de fichas e NPCs | Perfil até 900 × 1.200, com PNG/WebP capazes de preservar alpha e miniatura de até 240 px. O helper legado `preparePortrait` tem limite de 1.600 px no maior lado e exporta WebP .90. | Em cards/equipe, um retrato sem miniatura busca o original. A foto de NPC selecionado tem uma consulta adicional se faltar no cache. |
| Capas de campanhas e cenas | 16:9, até 1.600 × 900 (campanha) e 1.200 × 675 (cena), WebP e miniatura de até 460 px. `scene_cover` é um slot privado da campanha, distinto do mapa. | Capa ativa é eager. As da aba Cenas esperam interseção para assinatura/renderização. O mestre já consulta os metadados de todas as capas ao abrir a mesa, inclusive o Base64, mesmo em outra aba. Capas de campanha costumam usar o registro mais recente por vínculo e slot. |
| Itens, Criações e conteúdo personalizado | O catálogo oficial e os snapshots de itens usam documentos e referências mecânicas. A ilustração anexada a uma Criação usa o vínculo `creation_id`, perfil até 800 × 800 e miniatura de até 200 px. Pistas usam perfil de até 1.600 px/2,56 MP e miniatura de até 320 px. | A imagem de uma Criação não vira um novo objeto a cada instância de inventário. No editor, a imagem atual busca o original e a listagem conserva o histórico de anexos. A listagem de Criações tem N+1 de metadados. Pistas reveladas podem repetir esse padrão por asset distinto. |

Referências do código ao fim desta seção. [Perfis](../../src/lib/image-profiles.js) · [Exportação](../../src/lib/image-processing.js) · [Mapas](../../src/lib/tabletop-map.js) · [Retratos/tokens](../../src/lib/portrait-storage.js) · [Criações](../../src/lib/creation-images.js) · [Imagens privadas](../../src/components/PrivateImage.jsx) · [Tabletop](../../src/components/tabletop/TabletopWorld.jsx)

### Inventário por metadados, 25/11/2026

O inventário encontrou uma cena ativa, oito instâncias e a coluna de capa de cena no projeto hospedado. Cruzei o catálogo com os caminhos listados pelo Storage e com referências relacionais de cenas, tokens, NPCs e pistas. Cada objeto conta uma vez na tabela, mesmo quando serve a mais de um componente.

| Categoria do objeto | Objetos | Bytes físicos | Com miniatura no catálogo |
| --- | ---: | ---: | ---: |
| Retrato pessoal | 18 | 21.130.307 | 8 |
| Imagem de campanha sem vínculo relacional observado | 4 | 11.806.457 | 0 |
| Token pessoal | 33 | 6.559.002 | 15 |
| Token de campanha sem instância observada, reutilizável | 18 | 5.363.930 | 1 |
| Mapa vinculado | 1 | 3.125.177 | 0 |
| Objeto sem registro correspondente em `media_assets` | 4 | 3.022.447 | — |
| Retrato de campanha, sem vínculo de NPC observado | 1 | 2.384.763 | 0 |
| Capa de campanha | 4 | 1.069.828 | 0 |
| Token de campanha referenciado por instância | 8 | 506.272 | 8 |
| Capa de cena | 1 | 306.286 | 1 |
| **Total físico** | **92** | **55.274.469** | **33** |

Nenhum objeto foi classificado como anexo de Criação, pista ou imagem diretamente vinculada a NPC na amostra atual. O catálogo tem **88 registros**, com soma declarada de **52.252.022 B**. Todos os registros tinham um caminho encontrado no Storage e os tamanhos coincidiam. **55 PNGs** representam **51.468.693 B**, cerca de **93,1%** dos bytes físicos. **37 WebPs** são **3.805.776 B**. JPEG é aceito, mas não apareceu. Há **16 objetos ≥ 1 MiB**, dos quais **12 ≥ 2 MiB**. Mediana **274.545 B**, p95 por posição no inventário **2.437.213 B**, máximo **4.058.139 B**. Os metadados indicam `max-age=3600` nos 92 objetos. Esse campo armazenado não é uma captura dos cabeçalhos HTTP de download de produção.

### Tratamento para arquivos novos e existentes

- **Novos.** Manter a resolução e as dimensões lógicas do mapa e comparar o arquivo original com WebP no próprio navegador, mesmo quando o original já fica abaixo de 5 MiB. Usar .92 como candidato inicial, exigir economia material e preservar PNG/original quando a grade, textos, desenhos de linha ou transparência exigirem. Testar 100% e zoom máximo no Tabletop e limitar o número de canvases em memória em celulares. A transparência passou no teste da amostra de token da seção 8, sem diferenças de alpha nessa amostra.
- **Existentes.** Priorizar mapa vinculado e retratos sem miniatura que apareçam nos logs. Aplicar a política a uploads futuros primeiro. Em lote pequeno e autorizado futuramente, criar variantes por caminho imutável, comparar bytes e qualidade, verificar RLS nos dois papéis e manter os ponteiros originais enquanto a amostra é validada. O total de PNGs é teto de escopo, e o formato e a qualidade atuais não determinam a economia de cada arquivo. Não converter em massa apenas por extensão.
- **Miniaturas.** O limite atual de 64 KiB produz, no teto, 87.384 caracteres Base64 antes do envelope JSON. Isso poupa o GET do original em cards, porém aumenta o banco e o payload REST. Começar limitando a projeção à página visível e excluindo Base64 de consultas que só precisam da chave. Medir a necessidade de variantes binárias em Storage privado depois. O `UPDATE ... select('*')` do upload devolve a própria miniatura acabada de enviar. É uma oportunidade menor de reduzir a resposta quando o cliente pode montar o retorno com revisão/ID confirmados.

## 4. Auditoria de cache

| Camada | Evidência e efeito |
| --- | --- |
| HTTP do navegador | Uploads não passam `cacheControl` explicitamente, e o SDK instalado usa 3.600 s. O inventário confirma o valor nos metadados de todos os objetos. URL assinada completa, inclusive query de assinatura, identifica o recurso. Um novo token pode criar uma nova chave HTTP para o mesmo arquivo. Expiração da assinatura limita a verificação no servidor. Bytes ainda frescos no navegador podem ser reutilizados localmente conforme os cabeçalhos. Evitar alongar indiscriminadamente headers de dados privados. |
| Memória de imagens | `private-image-cache.js` deduplica metadados e URLs pendentes, TTL de **60 s** para metadados/snapshots, **105 s** em memória para URL assinada no Storage por **120 s**. Limites de 250 metadados, 120 URLs e 24 itens pré-carregados. Variantes sem miniatura normalizam para `full` e compartilham assinatura. Falhas podem limpar URL e tentar o original. Usuário/conta e perda de acesso limpam o cache do aplicativo. Uma atualização de página perde essa memória. |
| Memória de dados | TanStack Query com identidade/papel, `staleTime` de 20 s para ficha, 30 s campanha/biblioteca/modelos, 15 s inventário, 30 min catálogos, 10 min de coleta de cache. Realtime usa revisão e o carregamento da biblioteca pode semear fichas e campanhas. Rotas usam `fresh:true` em pontos explícitos, portanto o cache nem sempre evita leituras quando muda o foco ou o contexto. |
| Persistência | O aplicativo não usa IndexedDB, Cache API nem Service Worker para cache de mídia/fichas. Persistência de sessão do SDK e a flag de diagnóstico em `localStorage` têm outras finalidades. Logout limpa os caches da aplicação. Não executa limpeza geral do cache HTTP do navegador. |

Em `TabletopPage.jsx`, o jogador invalida deliberadamente metadados e URLs dos assets da cena anterior ao detectar outro ID ativo. Isso protege a tela da cena anterior, mas o retorno A → B → A pode exigir novos metadados e assinatura mesmo após poucos segundos. O mestre segue o caminho de `load()` e tende a aproveitar a memória durante o TTL, sujeito a mudanças, remoções e descarte. No Dashboard, prefetch e `hover`/foco em cards podem buscar antecipadamente imagens e inventário. A posição e o volume de prefetch devem ser medidos antes de ampliar o cache.

**Alternativa de menor risco.** Ocultar imediatamente os assets da cena anterior e reconsultar a cena autorizada como hoje. Só reutilizar cache pelo ID/caminho e variante imutável expressamente autorizado pela cena de destino. Renovar URLs apenas quando necessário e manter o TTL curto. Ao perder conta, vínculo ou visibilidade, descartar entradas e previews daquele escopo. Manter mapa só do contexto autorizado e nunca promover URL entre usuários, papéis, campanhas ou visibilidades.

**Cache persistente é condicional.** Começar sem armazenar blobs em disco pela aplicação. Se o HAR mostrar muitos downloads após F5/trocas de aba e o ganho justificar a complexidade, testar IndexedDB/Cache API apenas para variantes de baixo risco com chave de conta/campanha/visibilidade, versão do caminho, validade curta, teto de bytes e remoção LRU. Antes de servir, confirmar autorização e versão online. Limpar no logout, troca de conta, revogação ou exclusão, inclusive nas outras abas. Excluir da primeira implantação tokens secretos, mapas de preparação e dados privados de mestre, e evitar um cache offline aberto. O cache HTTP não responde a invalidação JavaScript por chave quando um URL já foi emitido. [Smart CDN e URLs assinadas](https://supabase.com/docs/guides/storage/cdn/smart-cdn) · [Cache de arquivos privados e revogação](https://supabase.com/kb/troubleshooting/storage-private-bucket-files-still-accessible-after-remove-access-or-logout)

## 5. Consultas e autosave

| Fluxo | Achado no código | Otimização compatível |
| --- | --- | --- |
| Biblioteca de personagens | `libraryQuery` carrega `characters.*` e fichas completas para cards, com junção de campanhas. Semeia o cache de ficha integral, o que evita uma leitura em certas visitas. O foco força novo carregamento. Hover/foco do card antecipa inventário. | Criar projeção de card com nome, conceito, regras, revisão e ID de retrato extraído do JSON. Manter cache de cards separado da ficha completa. Medir o ganho e a leitura adicional no primeiro clique. Trocar prefetch por intenção/limite consciente. |
| Biblioteca de campanhas | `campaigns.*` para mestre, chamada `campaign-deletion` modo `pending` mesmo no retorno com lista quente, e `latestAssets` traz todas as capas das campanhas consultadas para escolher a mais recente em JS. Pré-carrega até quatro imagens de interesse. Após 1.200 ms pode antecipar a outra biblioteca. | Uma linha de capa por campanha no servidor com RLS, seleção da página exibida, TTL separado para status pendente e reconciliação após operações reais. Desabilitar antecipação da outra biblioteca se os dados mostrarem pouco uso. |
| Central do Mestre e página de campanha | `campaigns` sempre fresca. Carga mestre padrão prepara oito leituras/widgets em paralelo, mais a hidratação em lote de fichas originais, capa e verificação do job. Jogador tem cinco leituras base depois da campanha. Eventos da campanha fazem merge e mesmo assim chamam `load(true)` com debounce de 300 ms. Histórico/actions/rolls ficam preparados antes da aba. O evento de equipe conhecido aplica patch pontual. | Separar overview de históricos, entidades, segredos, convites e modelos. Aplicar payload seguro ao cache quando completo e revalidar apenas o domínio necessário em erro/reconexão. Paginar histórico por cursor estável sem alterar a retenção. |
| Ficha e inventário | Cache compartilhado e guarda de revisão já evitam algumas releituras. Carregamento/salvamento da ficha pedem a linha completa. Inventário lista `content_instances.*`. Painéis carregam modelos inteiros e catálogos oficiais. Em alterações de item, callbacks reconciliam instâncias e ficha para preservar cálculo. | Manter payload completo quando edição ou conflito exigirem. Separar cabeçalhos de templates/catálogos da mecânica aberta ou incorporada, preservar o conjunto necessário para calcular recursos e efeitos. Aplicar revisão confirmada e limitar refetch a escritas com efeito colateral ou conflito. |
| Criações e imagens | Abertura de detalhe repete lista integral de `creations.*` para localizar um ID, além de campanhas, vínculos e compartilhamentos. Cada `CreationThumb` começa `latestAsset` antes da interseção. `ClueImage` consulta por ID por componente. O cache ajuda quando IDs coincidem. | Usar consulta por ID no detalhe e paginação/projeção na lista. Batch por página e só buscar metadados necessários. Na Central, agrupar IDs de imagens de pistas visíveis. |
| Rolagens | Histórico do painel usa `dice_rolls.*` com limite 5. Evento de campanha agenda novo SELECT em 80 ms, mesmo quando a resposta local inseriu o resultado no estado. Central limita em 100 e pega campos explícitos mais `result`. No servidor, caminho consolidado já usa RPC de contexto e RPC de gravação. | Cache compartilhado por campanha/visibilidade, mesclar INSERT por ID/comando, tratar DELETE/atrasos e revalidar só no bootstrap, lacuna, reconexão ou ação explícita. Manter ocultas as rolagens do mestre. |
| Evolução | Handler de progressão lê conta, ficha, permissões, comando anterior, catálogos de habilidades/rituais, snapshots de progressão e inventário, e confirma via RPC. O caminho é condicional e pouco frequente por desenho. Os catálogos inteiros pesam mais com crescimento. | Medir invocações e tamanho antes de intervir. Filtrar regras elegíveis no servidor ou consolidar contexto mantendo hash, validação e revisão. Ficha, snapshots e catálogo necessário continuam fontes de verdade para o cálculo. |
| PV, PE e SAN | Cliente otimista com comandos idempotentes. Equipe aplica atualização enxuta. No servidor `game-action` lê conta, ficha e inventário em paralelo, mais permissões conforme papel, e grava via RPC. O Tabletop também reage a UPDATE do original do participante com snapshot da cena. Notificações globais refazem consulta de 20 ações a cada rajada. | Separar mudanças de recursos das mudanças que alteram imagem/entidade, usar o evento estreito de equipe e limitar reconciliação. Usar payload autorizado no aviso quando completo, com recuperação paginada em lacunas. Preservar revisão, fila do autosave, idempotência e rollback. |

O polling periódico observado é **uma leitura de conta a cada 60 s por aba autenticada**, também no foco, em `AuthContext.jsx`. A implementação atual de cena usa eventos e foco/online, sem o polling de 10 s mencionado em documento antigo. A quantidade de chamadas por renderização varia com dependências efetivas. Seleção/foco, conteúdo e troca de identidade merecem medição no navegador, e o arraste em si está fora do ciclo de refetch. [Consultas](../../src/lib/mesa-queries.js) · [Dashboard](../../src/pages/Dashboard.jsx) · [Central](../../src/pages/CampaignPage.jsx) · [Fichas](../../src/components/character/CharacterSheet.jsx) · [Criações](../../src/pages/CreationsPage.jsx) · [Progressão](../../supabase/functions/character-progression/handler.js)

Há dois caminhos para consultar a capa mais recente, `latestAsset` e `latestAssets`. Eles usam a mesma chave final, mas coordenam requisições pendentes por estruturas diferentes. A janela em que um pedido individual coincide com um lote merece verificação. Centralizar a deduplicação é uma opção se a captura do navegador confirmar o efeito.

## 6. Realtime e tráfego de uma mesa

| Canal no código | Assinaturas e efeito |
| --- | --- |
| `mesa-resource-notices-<usuário>` | Global no app privado, INSERT de `game_actions` sem filtro de campanha no cliente, sujeito a RLS. Debounce de 250 ms para buscar 20 ações também em foco/reconexão. |
| `mesa-library-<modo>-<usuário>` | Dashboard observa `characters` ou `campaigns` pelo dono. Patch por revisão ou releitura quando o evento não contiver os dados necessários. |
| `mesa-campaign-<campanha>-<usuário>` | Central recebe `campaign_events` e equipe da campanha. Mudança no primeiro pode repuxar a página. Vitais da equipe entram por patch. |
| `mesa-team-<campanha>-<usuário>` | No Tabletop, tabela `tabletop_team_status` filtrada pela campanha. Patch granular. Fallback em respostas incompletas, foco e reconexão. |
| `mesa-scenes-<campanha>-<usuário>` | Avisos de `campaigns` e `tabletop_scenes`. Mestre também escuta INSERT de cena. Consulta RLS de confirmação ou recarga do mestre após 100 ms. |
| `mesa-tabletop-<cena>-<usuário>` | Tokens da cena, UPDATE da cena, `campaign_characters` da campanha e UPDATE dos originais pelo dono. Transformação aplica por linha/revisão. Outros caminhos podem refazer snapshot após 150 ms. A escuta do original pode reagir a outra ficha do mesmo jogador. A cena aberta tem sobreposição de assinaturas na tabela `tabletop_scenes` com o canal de catálogo. |
| `mesa-sheet-<tabela>-<ficha>` | UPDATE da ficha aberta, aplica a linha e reconcilia revisão em foco, online e subscribe. A ficha flutuante adiciona esse canal e pode repetir escuta da linha do original junto com a escuta mais ampla do Tabletop. |
| `mesa-dice-<campanha>` | Rolagens quando o painel existe. No Tabletop a aba Dados é inicial. Painel normal e ficha flutuante podem pedir o mesmo tópico. O SDK instalado reutiliza a instância e rejeita adicionar callback `postgres_changes` após subscribe. O teste local com o SDK retornou a mesma instância e a adição do segundo callback gerou erro. A colisão exige os dois painéis abertos na mesma conexão. |

Os efeitos removem canais, timers e listeners ao desmontar. A inspeção encontrou Postgres Changes como mecanismo usado pelo frontend, com zero inscrições em Broadcast ou Presence. Reconexão e colisão de tópico exigem validação na interface hospedada. Para dados, manter um canal por campanha e permitir que os dois painéis consumam o mesmo cache com controle de referência. Usar filtros existentes e políticas RLS. Se algum evento puder ficar invisível após revogação, sinalizar a invalidação de forma neutra e reler somente o contexto autorizado. Postgres Changes executa filtragem e verificação de permissão por assinante. [Relatório Realtime](https://supabase.com/docs/guides/realtime/reports) · [Limites Realtime](https://supabase.com/docs/guides/realtime/limits)

**Transformações de token.** O preview roda em `requestAnimationFrame` e estilos locais. Movimento envia `move_tabletop_token` no fim. Escala, rotação e espelhamento enviam `transform_tabletop_token` com alteração final. O movimento também cria um evento de histórico no banco, que a interface não assina diretamente. Conflito por revisão pode custar uma leitura e uma nova tentativa ou reconciliação. Seleção/arraste intermediário ficam locais. Uma atualização recebida do token não solicita outras linhas em condições normais e tampouco muda IDs de imagens.

**Cenário estimado para cinco abas.** Mestre + quatro jogadores, todos no Tabletop com Dados aberto, representam cerca de cinco conexões e até cinco canais por cliente (25 no conjunto), sem contar ficha flutuante, abas duplicadas ou reconexões. Com 60 movimentos, 20 redimensionamentos, 20 rotações e 10 espelhamentos concluídos, são **110 RPCs de escrita** e até **550 entregas** de UPDATE de token se todos tiverem visibilidade, antes de retries. Se uma amostra real medir payload médio de `T` bytes por entrega, volume de evento é aproximadamente `550 × T`. Com 1 KiB externo à medição seria **550 KiB**, apenas um exemplo dimensional. Trinta rolagens públicas separadas além do debounce podem produzir até **150 recargas de histórico** com cinco painéis ativos, além de até 150 entregas de inserts, invoke do autor e refetches causados por deletes da retenção em rajadas separadas. A quantidade efetiva depende de RLS, filtros, abas e agrupamento. Aumentar a frequência de gravação de gestos seria contraproducente. Manter uma gravação final e trabalhar primeiro no fan-out de consultas.

## 7. Fluxo do Tabletop

| Ação | Requisições e pontos de economia |
| --- | --- |
| Mestre abre a campanha | Abre a Central com dados de múltiplas abas e capa. Entrar no Tabletop é outra rota e chama `campaignQuery` fresca, lista de cenas, fichas da campanha e originais hidratados em lote. Mestre também carrega metadados de até 100 retratos/tokens da biblioteca e consulta a fila de limpeza. |
| Jogador entra na campanha | Central aplica RLS às partes consultadas. Ao abrir a mesa, lista a cena ativa, equipe e universo de fichas que RLS permite. O snapshot de cena relê cena, tokens, entidades e NPCs visíveis, com segunda hidratação de originais se houver vínculo vivo. A confirmação do subscribe pode coincidir com a carga inicial e duplicar leituras. |
| Mestre ativa ou troca de cena | RPC persiste ativação única e sinaliza pela campanha/linha da cena. O autor faz `load()` depois da operação e também pode receber o aviso Realtime. Cada jogador consulta sua cena ativa com RLS, descarta a exibição anterior e inicia snapshot. Mestre pode navegar por cenas preparadas que pode ver. Só a cena selecionada carrega mapa e tokens. |
| Volta a uma cena anterior | Jogador invalida a saída de todas as imagens mantidas no conjunto da cena. No retorno, autoriza de novo e frequentemente refaz metadados/assinatura. Mestre pode aproveitar as assinaturas existentes enquanto válidas. Mudanças no token ou no mapa que mantenham o mesmo asset não justificam largar a mesma variante autorizada. |
| Movimento ou transformação | zero requisições durante preview e uma escrita bem-sucedida no fim, com reconciliação seletiva conforme revisão. O evento do token remoto só altera a linha local. Update de visibilidade pode sinalizar pela campanha para retirar imediatamente o que deixou de ser autorizado. |
| Ficha/PV mudam | Equipe recebe vitais e atualiza card. Ficha aberta aplica revisão no próprio canal. No Tabletop, UPDATE no original do dono pode solicitar snapshot geral, apesar da aplicação do patch de equipe. Se imagem automática mudar de ID, há busca específica de metadados e download/miniatura daquele asset. Uma mudança de recurso pode acionar também a notificação global. |
| Rolagem | Invoke `dice-roll`, resultado confirmado com atualização local, Realtime da campanha e releitura do 5 mais recentes para cada painel ativo. Se a Central estiver aberta em outra aba, mede-se separadamente o canal de eventos e seus refetches. |
| Atualiza a página | Cache em memória reinicia, canais entram novamente, rota executa consultas iniciais e assina URLs conforme necessário. Cache HTTP só ajuda quando o navegador recebe a mesma chave e a política permite. HTML/JS estático da Vercel é outro orçamento. |

**Carga antecipada observada.** Listar cenas preparadas para o mestre inclui suas capas/metadados. Não há pré-download de mapas nem de tokens de cenas que o mestre ainda não abriu. Para o jogador, RLS limita à cena ativa e a tokens visíveis. As outras cenas e tokens secretos não entram no caminho normal. Dentro da cena, todos os tokens autorizados são eager e o mapa completo é eager. Os retratos da equipe são montados sem lazy explícito, embora haja miniaturas quando cadastradas. Priorizar miniaturas e imagens dos elementos necessários na primeira pintura. Se mapas maiores exigirem detalhe no zoom alto, avaliar variantes por resolução com os mesmos metadados de coordenadas e com chave de versão. Medir tamanho antes de considerar tiles.

**Princípio de revalidação.** Separar estado do catálogo, snapshot autenticado da cena e cache de assets. Escutar invalidação ativa em um lugar, aplicar revisão nova ao cache, e usar apenas uma reconciliação de bootstrap, seguida de reconexão ou conflito. Preservar os testes de troca rápida, mudança de visibilidade, revisão concorrente e acesso negado para mapa/token secreto. [Página do Tabletop](../../src/pages/TabletopPage.jsx) · [Eventos de cena](../../src/lib/tabletop-scene-sync.js) · [Persistência de token](../../src/lib/tabletop-token-motion.js)

## 8. Medições e limites da evidência

### Rede real em localhost e codecs do navegador

No Chrome headless, um servidor local entregou um corpo sintético de **3.125.177 B**, o mesmo tamanho do mapa inventariado, com `private,max-age=3600`. O primeiro acesso à URL A fez GET. Repetir A transferiu **0 B** conforme Resource Timing. Mudar apenas o parâmetro da assinatura para B fez novo GET. Retornar à mesma A transferiu **0 B**. Foram **2 GETs, 6.250.354 B de corpo** em quatro usos pelo navegador. Tempos locais por uso **45,6 / 12,4 / 32,2 / 9,1 ms**, uma única sequência em loopback. Isso demonstra o mecanismo de cache por URL completa no Chrome, sem medir o cache do CDN ou a latência do Supabase.

No mesmo navegador, as duas origens abaixo vieram de `public/assets` e foram reencodadas em dimensões iguais entre formatos. A amostra chamada mapa é uma ilustração local enquadrada, sem a grade/legendas do mapa de produção. A miniatura de mapa foi um experimento de codec, já que o pipeline de mapa atual não a gera.

| Amostra e dimensões | PNG | WebP | Miniatura WebP .78 |
| --- | ---: | ---: | ---: |
| Ilustração local 1.600 × 900 | 3.238.270 B | 393.124 B (.92), 275.618 B (.85) | 40.628 B (460 px) |
| Arte local transparente 512 × 512 | 72.271 B | 17.742 B (.90), 15.190 B (.78) | 8.378 B (320 px) |

Na amostra de token .90 houve **230.159 pixels totalmente transparentes** na origem enquadrada e **0 diferenças de alpha** entre todos os pixels comparados após decodificar o WebP. A amostra ilustra potencial de compressão, sem inferir a qualidade visual ou a economia dos mapas e retratos hospedados.

### Requisições em componentes atuais com backend simulado

React Test Renderer montou as rotas reais contra um cliente local em memória, com **12 ms de atraso artificial por resposta**, timers reais de debounce, usuário com e sem propriedade da campanha e duas cenas de teste. Contagem inclui REST/RPC/função/assinatura e o canal de notificações global. “Bytes” são JSON/assinatura decodificados da fixture, excluem bytes do mapa, dos retratos, cabeçalhos, transferência WebSocket, HTML e JS. “Última resposta” mede do início do fluxo à última resposta observada e pode estar após a primeira pintura. As janelas iniciais são curtas e excluem o prefetch opcional aos 1.200 ms e o polling de autenticação. O provedor de sessão foi substituído e o componente global de notificações foi remontado a cada visita da fixture, inclusive no retorno quente.

| Cenário | Requisições | Bytes da fixture | Última resposta | Canais/filtros ativos |
| --- | ---: | ---: | ---: | ---: |
| Biblioteca mestre fria | 4 | 5.140 | 297 ms | 2/2 |
| Retorno à biblioteca mestre | 2 | 32 | 281 ms | 2/2 |
| Biblioteca jogador fria | 6 | 5.725 | 279 ms | 2/2 |
| Retorno à biblioteca jogador | 1 | 2 | 294 ms | 2/2 |
| Central mestre após a biblioteca | 12 | 742 | 282 ms | 2/3 |
| Tabletop mestre frio | 24 | 18.928 | 394 ms | 5/10 |
| Tabletop jogador frio | 24 | 13.612 | 393 ms | 5/9 |
| Jogador troca A → B | 10 | 11.241 | 424 ms | 5/9 |
| Jogador retorna B → A | 10 | 11.241 | 437 ms | 5/9 |
| Foco de aba no Tabletop do jogador | 8 | 1.512 | 279 ms | 5/9 |
| Recebe transformação de token | 0 | 0 | — | 5/10 |
| Recebe uma rolagem | 1 | 2 (histórico vazio da fixture) | 109 ms | 5/10 |
| Recebe atualização do próprio PV, via equipe + ficha original | 5 | 1.043 | 186 ms | 5/9 |
| Biblioteca de Criações vazia | 5 | 235 | 284 ms | 1/1 |
| 30 cards de Criações que não entraram na área visível | 31 | 62 | 280 ms | 1/1 |

Os 30 cards de Criações dispararam 30 consultas de metadados e nenhuma assinatura antes da interseção. A chamada restante pertence ao aviso global. O mestre fez três leituras de fichas da campanha e três hidratações do original na abertura fria da fixture. O jogador refez uma assinatura do mapa em cada troca inclusive no retorno, com três chamadas de metadados por troca. As rotas desmontadas no experimento devolveram os canais simulados a zero. A reprodução da colisão do tópico de dados foi feita com o SDK real em localhost, independentemente da fixture.

### Benchmarks existentes executados novamente

| Teste | Resultado observado | Método |
| --- | --- | --- |
| Biblioteca → ficha, cinco visitas | 3 leituras no caminho atual, contra 20 no caminho de comparação. Primeira visita 62,53 ms, quatro retornos 0,16–0,55 ms | `bench-navigation-cache.mjs`, 25 ms artificiais por leitura, isola os repositórios do app |
| Seis cards com miniatura | 0 assinaturas/0,22 ms, contra 6/34,62 ms sem miniaturas na fixture | `bench-image-requests.mjs`, 25 ms artificiais, não inclui bytes de miniatura |
| Ação de recurso | 0 releituras do cliente em 20 ações simuladas vs 20 no caminho anterior. Mediana visual 0,06 ms, confirmação 31,61 ms no caminho atual | `bench-resource-path.mjs`, 20 ms artificiais por viagem |
| Rolagem manual / perícia | 2 leituras/RPCs de banco no caminho consolidado em cada cenário, contra 4/6 anteriores. A 20 ms simulados, p50/p95 de 94,3/96,0 ms e 94,0/95,9 ms | `bench-dice-latency.mjs`, 12 iterações por cenário com atraso |
| Árvore de mundo com 40 tokens | Mediana da atualização de recurso de 0,002 ms, 0,04 ms acumulados em 20 atualizações de árvore memoizada | `profile-tabletop-render.mjs`, React Profiler isolado, não mede FPS real |

**O que é provado.** Inventário físico atual, formatos, tamanhos, metadado de cache, caminhos de código, repetição de assinatura e consultas nos testes controlados, ausência de tráfego de preview na implementação e colisão do SDK.

**O que é provável.** Retratos legados e mapas grandes repetidos geram descargas consideráveis quando usados em primeira abertura, F5, reentrada e troca de assinatura. Fetch de Base64 de itens fora da aba e releituras de snapshots aumentam REST. As proporções não estão observadas no ciclo hospedado.

**O que precisa de validação.** Ranking por endpoint e por arquivo no uso hospedado, taxa `HIT/MISS/BYPASS`, distribuição temporal das visitas, colisão de dados na interface publicada, perda de eventos/reconexões, p50/p95 regionais, CPU e tamanho das tabelas/TOAST. O inventário é uma fotografia de metadados de objetos atuais. Foram **9 respostas 200, 92.178 B de corpos JSON decodificados**, sem conteúdo das imagens de produção. Não estimei bytes no fio dessas chamadas, capacidade de renderização de dispositivos de jogadores ou fração real da cota.

## 9. Armazenamento, dependências e limpeza

O caminho do objeto é gerado a partir do asset e do autor. `media_assets` pode pertencer à ficha pessoal, ficha de campanha, campanha ou Criação. Cenas apontam para mapa e capa. Instâncias apontam para imagem e imagem automática. NPCs narrativos apontam para retrato/token. Pistas/revelações também referenciam assets. O JSON da ficha referencia o retrato selecionado, a galeria e os estados do token. Preservar também arquivos das Criações, capas atuais/históricas, variantes pessoais, snapshots e manifests de exclusão/cópia de campanhas. Registro de vínculo vivo e a ficha original são entidades distintas.

A exclusão recente remove a cena e dependências em transação e verifica referências antes de retirar assets exclusivos de mapa/capa. A transação guarda caminhos retirados numa fila privada. A API do Storage apaga o arquivo depois e a RPC confirma a ausência antes de retirar a pendência. O mestre chama a rotina ao abrir, em reconexão ou após operações específicas, em lote de até 100. Troca de capa/mapa segue o mesmo princípio de revisão de vínculos. Uma entrada sem catálogo pode ser um item pendente desse mecanismo ou do processamento de campanha. Consultar ambos antes de classificar. Uploads interrompidos e substituição de retrato, capa de campanha ou NPC deixam candidatos históricos por desenho ou por falha de múltiplos passos. Preservar originais de biblioteca desvinculados da cena.

| Sinal encontrado | Quantidade/tamanho | Interpretação e verificação |
| --- | ---: | --- |
| Objeto sem linha correspondente em `media_assets` | 4 / 3.022.447 B | Candidato a conciliar com filas, manifests e reservas recentes. Ausência no catálogo, isoladamente, não autoriza remoção. |
| Imagem de campanha sem mapa/capa/pista/instância/NPC na junção feita | 4 / 11.806.457 B | Revisar referências em JSON, uso indireto, intenção de reutilização e histórico. Maior objeto desse grupo tem 4.058.139 B. |
| Mesmo tamanho e ETag informado | 12 grupos, 13 cópias excedentes candidatas, 2.368.216 B | Evidência de candidatos, não comprovação de conteúdo idêntico ou que os escopos podem ser unificados. Preservar RLS, titularidade, tipo de uso e referências. Os grupos podem sobrepor as categorias acima. |
| Registro de mídia sem objeto ou com tamanho divergente | 0 nas duas verificações | A coincidência se limita ao instante e à amostra do inventário. |
| Criações antigas, dados de teste, históricos e tombstones | Sem quantificação hospedada | Rotular pelo dono e data com evidência e revisão humana. Nunca inferir teste só pelo nome. A retenção de rolagens preserva dependências de combate e crítico. `private.expired_*` preserva idempotência e pode crescer. Medir índices, TOAST, contagens, bloat e idade antes de propor retenção adicional. |

### Procedimento futuro, após aprovação

1. Rodar dry-run somente leitura com contagem e motivo por candidato. Cruzar caminhos normalizados, relações, JSON, snapshots, filas, manifests, histórico legítimo e uploads recentes. Aguardar uma janela de observação e repetir o cruzamento para excluir concorrência.
2. Para duplicidade, usar hash forte apenas em amostra aprovada ou calcular no momento de uploads futuros. Classificar equivalência funcional separadamente do hash. Documentar a rota de restauração e testar recuperação de um caso representativo em staging.
3. Antes de uma remoção real, preservar objetos e ponteiros num backup/quarentena privados com verificação de integridade, validade e dono. Backup de Postgres protege metadados, mas os binários do bucket precisam de cópia própria. Orçar a cópia para evitar egress inesperado. [Backups do Supabase](https://supabase.com/docs/guides/platform/backups)
4. Fazer lotes pequenos, revalidar referências na transação, usar a API do Storage e registrar falhas retomáveis. Nunca editar `storage.objects` diretamente para excluir conteúdo. Tratar rollback de ponteiros e restauração do binário como etapas distintas. [Esquema Storage](https://supabase.com/docs/guides/storage/schema/design) · [Migração de capas e exclusão](../../supabase/migrations/20261205120000_tabletop_scene_covers_and_transforms.sql) · [Retenção existente](../../supabase/migrations/20261202120000_token_gallery_and_history_retention.sql)

## 10. Recomendações, estimativas e plano

| Ordem | Recomendação | Prioridade | Impacto esperado | Complexidade | Risco e dependência |
| --- | --- | --- | --- | --- | --- |
| 0 | Fixar linha de base por projeto/serviço e amostra de sessão, com métodos da seção 12 | Crítica | Permite escolher se o gargalo é Storage ou Database/Realtime | Baixa | Baixo. Requer export/captura do painel, janela identificada e acesso a staging. |
| 1 | Tirar recriação evitável de URL em retornos autorizados, consolidar bootstrap/invalidações e preservar assinatura curta | Alta | Alto para mapas acessados com frequência e médio em REST | Média | Alto se reutilizar sem checar RLS. Depende de chave imutável de asset, revisão/cena autorizada, testes com papéis e revogação. |
| 1 | Compartilhar canal/cache de rolagem, aplicar mudanças por linha, revalidar lacunas e separar o snapshot da cena das atualizações de PV e catálogo | Alta | Médio/alto em leituras e estabilidade da ficha flutuante | Média | Médio. Depende de ordenação/deduplicação por revisão/ID, retenção e testes de rolagem oculta. |
| 1 | Agrupar miniaturas por página/aba, carregar uma capa por campanha e omitir colunas sem uso | Alta | Médio/alto em Storage e REST conforme acervo | Baixa/média | Médio. Depende de paginação, fallback de legado, revalidação de asset e evitar cachear ficha parcial como integral. |
| 2 | WebP comparado para novos mapas e miniaturas legadas priorizadas por uso | Alta | Alto por arquivo grande acessado repetidamente, com possível ganho em armazenamento | Média | Médio/alto para texto fino e memória mobile. Requer QA visual e binário original recuperável. Backfill em piloto, sem converter automaticamente todos os arquivos. |
| 2 | Separar overview da Central, reduzir consultas de listagem de Criações e inventário, medir polling de conta e notificações | Média | Médio em REST e processamento | Média | Médio. As projeções e novos triggers não podem comprometer autosave, RLS, atualização otimista e detecção de conta desativada. |
| 3 | Revisar candidatos e limpar em duas fases com backup e dry-run | Média para Storage, baixa para egress imediato | Até os bytes dos candidatos comprovados | Média | Alto se classificar erroneamente. Depende de aprovação, referência em JSON, filas e restauração ensaiada. |
| 4 | Piloto de persistência privada curta ou de R2 quando o painel demonstrar necessidade | Condicional | Depende do perfil de revisitas e da distribuição da cota | Alta | Alto por revogação e migração. Depende de baseline, controle de acesso auditado e dados reais após as primeiras etapas. |

### Economia fundamentada por unidade

- **Mapa medido.** Cada GET completo evitado do mapa inventariado representa até **3,125 MB** de corpo. Um retorno evitado em cinco dispositivos equivale a **15,63 MB**. Dez retornos equivalentes dão **156,26 MB**, se todas essas transferências hoje fossem completas. Só a parcela de transferências sem cache entra na economia de egress não cacheado. Com compressão futura de 30% ou 60% em qualidade aprovada, um carregamento em cinco dispositivos pouparia aproximadamente **4,69 MB** ou **9,38 MB** de corpo. As taxas são cenários de sensibilidade, não medições do mapa hospedado.
- **Miniaturas.** Cálculo por retrato que aparece em card é `downloads completos evitados × (bytes do original − bytes novos da resposta atribuíveis à miniatura)`. Base64 bruto tem aproximadamente `4/3` do binário antes de compressão HTTP/JSON. Em arquivo usado só no editor, a miniatura pode acrescentar bytes sem evitar o original. Captar leitura de cards antes de fazer backfill generalizado. As amostras da seção 8 dão valores de laboratório, não projeções para os dez retratos sem miniatura.
- **REST/Realtime.** Um UPDATE de token recebeu zero GETs no teste. A eliminação de um refetch completo de próprio PV evita até cinco operações daquele fluxo na fixture e não dispensa a gravação do comando. Cada releitura de histórico evitada substitui um bloco de até cinco resultados pelos bytes da linha entregue via evento, com revalidação eventual. Multiplicar frequências reais e payloads p50/p95 por papel, sem somar economia de bytes WebSocket com JSON REST como se fossem a mesma operação.
- **Limpeza física.** O máximo observado de candidatos por ETag/tamanho é **2,37 MB** se todo o excedente for confirmado e puder ser retirado. Os **3,02 MB** sem catálogo e **11,81 MB** sem referência relacional observada são outros universos de revisão, não ganhos autorizados ou aditivos. Excluir arquivos frios pode poupar armazenamento físico e não alterar o egress mensal.
- **Ciclo.** Para projetar `GB poupados = GB não cacheados da categoria × fração de tráfego atingida × redução medida nessa fração`. Substituir as três parcelas por dados verificados. O total de 3,26 GB sozinho não permite atribuir ganho percentual global nem prometer manter-se no Free.

### Alterações futuras por fase e possíveis migrações

1. **Instrumentar e consolidar com menor mudança.** `src/pages/TabletopPage.jsx`, `src/lib/tabletop-scene-sync.js`, `src/lib/private-image-cache.js`, `src/components/character/DicePanel.jsx`, `src/components/ResourceNotifications.jsx` e `src/lib/query-cache.js`. Sem mudança de banco se reutilizar os payloads atuais. Capturar contagem de assinatura/GET, bytes e revisões descartadas com IDs sanitizados.
2. **Reduzir payload e pré-carga.** `src/pages/Dashboard.jsx`, `src/pages/CampaignPage.jsx`, `src/pages/CreationsPage.jsx`, `src/components/creations/CreationThumb.jsx`, `src/lib/mesa-queries.js`, `src/lib/creation-repository.js`, `src/components/character/ContentPanel.jsx` e cache de metadados. Começar com projeções JS/PostgREST e paginação. Para escolher um asset mais recente por vínculo ou expor resumo JSON, pode caber uma view com `security_invoker` ou RPC autorizada e índices de vínculo/ordenação, só após plano/linha de base. Manter a superfície RLS em testes.
3. **Melhorar imagens.** `src/lib/image-processing.js`, `src/lib/image-profiles.js`, `src/lib/tabletop-map.js`, `src/lib/image-upload.js`, `src/components/PrivateImage.jsx` e `src/components/tabletop/TabletopWorld.jsx`. Comparar WebP e mapear perfis não requer migração. Variantes binárias separadas, ponteiros versionados ou quarentena rastreável podem exigir nova migração com FKs, políticas e manutenção da fila. Backfill de miniatura usa estrutura existente sob autorização e verificação de volume.
4. **Só após medir.** Se as funções forem representativas no egress, avaliar `supabase/functions/game-action/handler.js`, `supabase/functions/character-progression/handler.js` e `src/lib/character-repository.js`. Um novo contexto RPC, índice de retenção ou tabela de eventos compactos exige migração explícita, métricas de chamada, regressão de idempotência, comparação com o índice atual e reversão testada. Não trocar Postgres Changes por Broadcast por padrão.

Antes de ampliar cada etapa, comparar a mesma sessão, papéis, abas e ordem de ações, e testar de saída/reentrada, F5, revogação, token secreto, rolagem oculta, autosave com conflito, atualização de PV/PE/SAN e recuperação de upload. Priorizar ganhos em bytes efetivamente contabilizados em ciclos equivalentes.

## 11. Supabase atual versus Cloudflare R2 privado

| Critério | Otimizar Supabase atual | R2 Standard privado, futuro |
| --- | --- | --- |
| Custo e franquia | Free cobre 1 GB em Storage e 5 GB em cada classe de egress. O inventário atual representa cerca de 5,53% de 1 GB. Smart CDN está habilitado no Pro e superiores. Transformações gerenciadas do Storage não estão incluídas no Free. | Sem cobrança de egress direto do R2. Free Standard inclui 10 GB-mês, 1 milhão de operações classe A e 10 milhões classe B por mês, com preços excedentes de US$ 0,015/GB-mês, US$ 4,50/milhão A e US$ 0,36/milhão B. Proxy/Workers, observabilidade e outras rotas têm limites próprios. |
| Limites | O MESA limita imagens a 5 MiB. Mantém padrão de upload simples e o controle pelo mesmo projeto do banco. | Teto de upload PUT simples 5 GiB, multipart até cerca de 5 TiB. Nenhuma vantagem necessária para arquivos do tamanho atual. |
| Segurança | RLS existente controla objeto e contexto. URL curta continua sendo credencial portadora até expirar conforme a forma de acesso. | RLS do Supabase não protege R2 automaticamente. Componente servidor precisa autenticar sessão, validar autorização/visibilidade atual via Supabase e só então assinar GET/PUT curto por asset. Credencial R2 fica no servidor. Bucket privado e chaves por escopo. |
| Latência e cache | Uma arquitetura tem menos pontos de falha. Recuperar URLs na memória e reduzir bytes pode dar ganho mesmo sem Smart CDN. | A assinatura/proxy acrescenta verificação e viagem de rede. URL presigned R2 usa domínio S3 e também exige estratégia de cache e revogação. Um Worker autenticado pode controlar a resposta, com atenção a custos/limites, privacidade e latência regional. |
| Impacto e migração | Mudanças menores, versáteis e reversíveis primeiro. | Pode retirar do Supabase o tráfego de arquivos transferidos pelo R2. REST/Auth/Realtime e miniaturas inline permanecem no Supabase. A leitura da origem na migração pode consumir egress. Seriam necessários copiar, verificar hash/MIME/tamanho, manter leitura de fallback, migrar ponteiros e tratar falhas de autorização, limpeza e rollback em dois provedores. |

Reavaliar R2 se, após reduzir downloads repetidos e otimizar os arquivos ativos, os relatórios confirmarem que Storage não cacheado continua sendo o principal fator de risco para o Free. Começar por amostra autorizada e reversível de mapas, preservando o Supabase como fonte de permissão. [Preços R2](https://developers.cloudflare.com/r2/pricing/) · [Limites R2](https://developers.cloudflare.com/r2/platform/limits/) · [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) · [Workers Limits](https://developers.cloudflare.com/workers/platform/limits/) · [Supabase Billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Supabase Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)

## 12. Informações adicionais do painel

Fornecer capturas ou export com o **mesmo intervalo e filtro do projeto MESA**, sem nomes de contas, IDs de clientes, credenciais, cookies ou parâmetros de URLs assinadas:

1. **Organization → Usage → Egress.** Datas de início/fim e próximo reset do ciclo, fuso, totais cacheado/não cacheado, projeto/branch selecionado e tabela ou tooltip por dia e serviço (Storage, Database/PostgREST, Realtime, Auth, Edge Functions, Shared Pooler e outras linhas que apareçam). Incluir picos e horários aproximados das sessões, e confirmar se 3,26 GB é agregado da organização. Anexar o gráfico de **Storage Size** para comparar a tendência histórica com o inventário pontual. [Manage Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
2. **Logs Explorer/Observability → Storage/API Gateway**, para um pico e uma sessão representativa. Top 10–20 caminhos de Storage normalizados por bytes, quantidade de GETs por status (200/206/304/4xx), `content-length` e `cf-cache-status` quando capturados, mais contagem de assinaturas. Agregar/remover tokens dos URLs e desconfiar de soma parcial se houver valores ausentes. Separar bytes de download e respostas pequenas de assinatura/listagem. Se o plano não mostrar o ciclo todo, usar janela disponível e registrar retenção. [Campos de logs](https://supabase.com/docs/guides/observability/log-field-reference)
3. **Advisors/Query Performance e Database.** Top consultas por chamadas, linhas retornadas, tempo total, média/p95 quando disponível e janela da coleta. Incluir `tabletop_scenes`, `tabletop_tokens`, `characters`, `campaign_characters`, `media_assets`, `dice_rolls`, `game_actions`, `content_instances` e catálogo. Informar tamanho do banco por projeto e principais tabelas/índices, incluindo TOAST e, se acessíveis, `private.expired_*` e fila de limpeza. Informar CPU/IO e conexões no período. [Diagnóstico de Database Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
4. **Project → Product Reports → Realtime.** Entregas Postgres Changes por hora/sessão, pico de clientes conectados, quedas, retries/resubscribe, atraso de replicação se disponível e eventos agrupados por tabela/tópico quando possível. Registrar quantas pessoas, abas e fichas/painéis de dados estavam abertos. [Realtime Reports](https://supabase.com/docs/guides/realtime/reports)
5. **Edge Functions/Auth.** Invocações, erro, latência p50/p95 e bytes/volume por função quando disponível, ao menos `dice-roll`, `game-action`, `character-progression`, `campaign-deletion` e `private-auth`. Confrontar o p95 de cada função com Database Egress sem dupla contagem das linhas do dashboard.
6. **DevTools em staging, ou em uma sessão típica já planejada.** Export sanitizado de Network/WS com cache habilitado, papel e hora, para abrir biblioteca, abrir mesa, trocar A → B → A, arrastar/transformar, alterar PV, rolar e F5. Marcar `(from memory cache)`/`(from disk cache)`, tamanho transferido e tamanho de recurso, e confirmar se mesma imagem voltou com assinatura nova. Separar domínios Vercel e Supabase. Repetir em condição fria local/staging, sem recarregar repetidamente a produção para fabricar amostras.

## 13. Fase 02 — Otimização de imagens aplicada localmente

- **Mapas novos.** O editor tenta WebP a 92% sem redimensionar quando o arquivo já cabe no perfil. As qualidades 87% e 82% entram quando o candidato anterior excede o limite ou a economia é insuficiente. Um candidato precisa poupar pelo menos 15% e 16 KiB em relação ao original válido ou ao PNG enquadrado, além de passar pela comparação de alpha, erro de cor e bordas de alto contraste. A amostra de linhas finas manteve o PNG byte a byte. O envio usa as dimensões validadas pelo editor e dispensa uma segunda decodificação para confirmar o mapa. [Pipeline](../../src/lib/image-processing.js) · [Validação no envio](../../src/lib/tabletop-map.js)
- **Tokens novos.** Perfil quadrado continua limitado a 512 px. O editor começa em **Mostrar imagem inteira** para preservar a arte quando a origem não é quadrada. Um recorte escolhido na prévia continua valendo. O WebP só substitui o PNG quando há economia e o alpha enquadrado passa pela comparação exata. A mudança está no upload da arte e usa os mesmos perfis para as variantes existentes. [Perfis](../../src/lib/image-profiles.js) · [Editor](../../src/components/ImageUploadEditor.jsx)
- **Retratos, capas, Criações e pistas.** Qualidades WebP por perfil e miniaturas com os mesmos tetos existentes de 200–460 px e 64 KiB, com tentativa em dimensão menor se necessário. O retorno REST da gravação da miniatura contém apenas o ID. Em cards de Criações, a consulta de metadados espera a proximidade da área visível e a miniatura autorizada é usada quando disponível. [Perfis](../../src/lib/image-profiles.js) · [Upload privado](../../src/lib/image-upload.js) · [Card de Criação](../../src/components/creations/CreationThumb.jsx)
- **Mural.** A versão WebP de 3.200 × 1.799 recebeu a mesma composição e sobreposição escura. A regra CSS só solicita o fundo quando uma tela que o utiliza está montada. O teste local observou zero requisições durante o carregamento e na tela sem mural, e uma ao exibir uma tela com mural. A versão de 21.058.857 B segue disponível na revisão auditada `777442b`. [Estilo](../../src/theme.css) · [Mural](../../public/assets/backgrounds/ordem-paranormal-mural.webp)

### Amostras locais e comparação visual

Medição no Chrome com arquivos de `public/assets` e amostras preparadas localmente a partir deles. A resolução final segue o enquadramento de cada perfil. Os resultados são destas amostras e não projetam a mesma economia para os arquivos hospedados.

| Amostra | Original, dimensões e bytes | Final, dimensões e bytes | Redução | Qualidade WebP | Verificação visual e alpha |
| --- | --- | --- | ---: | --- | --- |
| Mapa detalhado | PNG · 1.600 × 900 · 2.961.763 B | WebP · 1.600 × 900 · 360.104 B | 87,84% | 92% | Texturas, contornos e placa legíveis. Alpha idêntico, amostra opaca. |
| Mapa com linhas finas e texto | PNG · 1.600 × 900 · 2.485.904 B | PNG · 1.600 × 900 · 2.485.904 B | 0,00% | — | Original idêntico, preservando a grade colorida e as letras pequenas. |
| Token transparente | PNG · 860 × 360 · 145.830 B | WebP · 512 × 512 · 18.962 B | 87,00% | 94% | Arte inteira no quadro quadrado, bordas transparentes e zero diferenças de alpha no quadro de saída. |
| Retrato | PNG · 1.200 × 1.600 · 2.231.599 B | WebP · 900 × 1.200 · 97.012 B | 95,65% | 92% | Retrato e enquadramento legíveis. Alpha idêntico, amostra opaca. |
| Capa de campanha | PNG · 1.920 × 1.080 · 4.272.503 B | WebP · 1.600 × 900 · 328.398 B | 92,31% | 90% | Composição horizontal e título conferidos. Amostra opaca. |
| Capa de cena | PNG · 1.920 × 1.080 · 4.272.503 B | WebP · 1.200 × 675 · 244.600 B | 94,28% | 91% | Mesmo enquadramento, com título e elementos principais legíveis. Amostra opaca. |
| Criação | PNG · 900 × 900 · 326.879 B | WebP · 800 × 800 · 124.564 B | 61,89% | 90% | Silhueta e fundo transparente preservados, com zero diferenças de alpha no quadro de saída. |
| Pista | PNG · 1.024 × 768 · 1.223.090 B | WebP · 1.024 × 768 · 244.684 B | 79,99% | 94% | Texto conferido na imagem completa. Alpha idêntico, amostra opaca. |
| Mural | WebP · 4.269 × 2.400 · 21.058.857 B | WebP · 3.200 × 1.799 · 765.174 B | 96,37% | 88% | Arte comparada lado a lado em fundo de desktop, recorte vertical e detalhe sem sobreposição. Composição, letreiro e fios mantidos na visualização de fundo. |

As miniaturas abaixo foram geradas a partir do canvas enquadrado. Para estimar o ganho num card, a coluna de redução compara o tamanho da miniatura com o da imagem WebP completa correspondente. Todas usaram qualidade 78%.

| Miniatura | Resolução WebP | Tamanho | Redução ante a imagem completa | Verificação |
| --- | --- | ---: | ---: | --- |
| Token | 320 × 320 | 8.444 B | 55,47% | Arte inteira e transparência no card. |
| Retrato | 180 × 240 | 8.528 B | 91,21% | Enquadramento legível no card. |
| Capa de campanha | 460 × 259 | 33.832 B | 89,70% | Proporção e composição identificáveis no card. |
| Capa de cena | 460 × 259 | 34.244 B | 86,00% | Proporção e composição identificáveis no card. |
| Criação | 200 × 200 | 13.256 B | 89,36% | Transparência e silhueta mantidas no card. |
| Pista | 320 × 240 | 19.326 B | 92,10% | Composição visível na miniatura. Leitura fina conferida na versão completa. |

### Verificação da interface e publicação

- No Chrome com viewport de 390 px e CPU emulada a 4× de lentidão, o editor mostrou **Preparando…** antes da conversão da imagem de 3.200 × 1.799. Foram observados 329 quadros durante a tentativa, com intervalo máximo de 42 ms. Uma falha de confirmação simulada preservou o enquadramento e a segunda tentativa reutilizou a conversão. Essa é uma emulação, sem medição em aparelho físico.
- O card de Criação fora da área visível não consultou os metadados. Ao rolar até ele, fez uma consulta e renderizou a miniatura WebP em `data:`, sem buscar a imagem completa.
- `npm test` passou com 314 testes. `npm run build` produziu o frontend de produção com o mural otimizado.
- A etapa usa o esquema e as políticas atuais. Pode ser publicada junto com o próximo frontend. O inventário do Supabase permanece como linha de base da auditoria e não houve conversão retroativa.

## 14. Fase 03 — Validação final de imagens

O retorno a uma cena visitada passou de dois downloads de mídia para zero no cenário local A → B → A. O navegador reaproveitou o mapa e o token já carregados. A aplicação voltou a consultar os metadados autorizados antes de exibir os arquivos da cena.

### Auditoria e ajustes

| Superfície | Comportamento verificado |
| --- | --- |
| Personagens, retratos e tokens | Cards usam a miniatura cadastrada com fallback para arquivos legados. Os primeiros cards são prioritários. A ficha pessoal abre o retrato completo. A biblioteca reaproveita metadados na montagem e dispensa o pré-carregamento paralelo dos cards e da área de outro perfil. |
| Capas | As consultas individual e em lote da capa de campanha compartilham a mesma requisição pendente. A Central pode usar a miniatura já em memória desde a primeira renderização. A capa da cena ativa é prioritária e os cards da lista aguardam proximidade da área visível. |
| Tabletop | O mapa completo tem prioridade alta. Tokens no mapa usam a variante existente de token. As imagens das listas laterais aguardam proximidade da área visível. Ao mudar a cena ativa do jogador, o cliente descarta os metadados anteriores. Uma URL assinada ainda válida só é reutilizada depois que a consulta autorizada retorna o mesmo ID e caminho. A política de assinatura mantém 120 s no Storage e até 105 s de reuso em memória. |
| Criaturas e NPCs | O retrato da criatura e a prévia do token usam as variantes correspondentes. O retrato do NPC no card e na mesa também usa sua variante. Ativos legados sem miniatura usam o arquivo integral. |
| Mural e arquivos estáticos | O mural de fundo conserva o WebP de 765.174 B da Fase 02. As quatro referências estáticas de imagem encontradas no código existem no diretório público e no build. O mural anterior de 21.058.857 B permanece na revisão registrada na Fase 02. |
| Criações, itens e pistas | Cards de Criação usam miniaturas e a tela de edição usa a imagem completa. A ficha só busca a imagem do item associado quando o detalhe expandido se aproxima da área visível. O componente de anexo de pistas conserva a imagem completa para leitura, mas o fluxo de pistas está fora da navegação ativa da Central, conforme verificação de referências no código. |

Se uma miniatura não decodificar, o componente tenta o original. Se o download do original falhar, os consumidores simultâneos compartilham uma renovação da assinatura e a imagem tenta abrir mais uma vez, inclusive se o serviço devolver a mesma URL. A prévia local de um upload confirmado fica visível até a nova imagem decodificar. A troca de conta, o logout e a perda de acesso à campanha continuam limpando o cache privado nas rotas existentes.

### Medições antes e depois

Chrome headless em 1.366 × 900, com três contextos novos por versão anterior e versão final. As duas versões são builds de produção do frontend. O servidor local simulou REST, assinaturas e Storage com os mesmos arquivos e atrasos nas duas versões. A primeira linha mede da navegação até a exibição do retrato e da capa. As demais medem da ação até a imagem da etapa estar decodificada. A contagem inclui os corpos de resposta observados no servidor até 300 ms após a imagem aparecer, sem cabeçalhos. Os valores são medianas por etapa.

| Etapa | Tempo até as imagens, ms | Requisições de origem | Corpos de resposta, B |
| --- | ---: | ---: | ---: |
| Biblioteca inicial | 1.164 → 995 | 37 → 37 | 2.548.690 → 2.547.929 |
| Ficha de personagem | 353 → 300 | 19 → 19 | 489.830 → 489.959 |
| Retorno à biblioteca | 27 → 19 | 0 → 0 | 0 → 0 |
| Abertura da campanha | 159 → 145 | 10 → 10 | 45.844 → 45.892 |
| Primeira entrada no Tabletop | 662 → 519 | 20 → 19 | 1.116.476 → 1.116.595 |
| Primeira troca para B | 583 → 534 | 16 → 15 | 1.021.076 → 815.168 |
| Retorno à cena A | 536 → 409 | 16 → 12 | 1.021.090 → 49.943 |

O `DOMContentLoaded` da primeira navegação teve mediana de 107 → 85 ms. Os tempos de imagem da biblioteca inicial variaram de 1.086 a 1.245 ms antes e de 986 a 1.047 ms depois. O número de requisições e o volume da carga inicial ficaram próximos. As três repetições por versão limitam conclusões sobre a melhora de tempo.

O ganho repetido nas três execuções ficou na troca de cenas. Ao abrir B, o token compartilhado manteve sua assinatura e evitou baixar 205.847 B. Ao voltar a A, a assinatura e o corpo de ambos os arquivos foram reaproveitados, evitando transferir 971.021 B de mídia. As três respostas com metadados somaram 48.087 B em cada troca, nas duas versões. O mural é servido pelo frontend e já estava otimizado no início da Fase 03. O projeto hospedado ainda pode ter latência em REST e Storage, cabeçalhos de cache diferentes dos usados no ensaio e imagens legadas sem miniaturas. As medições locais não quantificam o tráfego, o tempo de rede ou o Realtime do Supabase em produção.

### Verificações visuais e funcionais

- A comparação lado a lado com as amostras da Fase 02 conferiu nitidez do retrato, composição das capas e do mural, texto e grade do mapa e texto na pista completa. O mapa de teste com linhas finas conservou o PNG byte a byte. Na amostra de token aceita como WebP, o alpha permaneceu idêntico no enquadramento de saída. O pipeline de compressão e seus limites seguem os descritos na Fase 02.
- No build final, o Chrome exibiu mapa, capa e token no desktop e em viewport móvel de 390 × 844. No desktop, a roda do mouse alterou o zoom e um arraste produziu uma única confirmação de posição. Após negar os metadados do mapa de A na simulação, a tela deixou de exibir o mapa e não fez um novo download.
- Na ficha da criatura, uma miniatura corrompida foi substituída pelo retrato completo com um único download. O token da criatura só foi baixado ao abrir o editor.
- No celular emulado, a imagem do item fez zero consultas com o detalhe fechado e uma ao abrir, usando a miniatura. Uma capa com erro HTTP transitório reapareceu após renovação. O editor rejeitou um PNG inválido e abriu a prévia ao selecionar um PNG válido em seguida.
- A validação de interface usou arquivos locais representativos e emulação no Chrome. A entrega em tempo real do Supabase e dispositivos físicos permanecem fora das medições.

### Testes e publicação

- `npm test` passou com 317 testes. Três novos cenários cobrem a deduplicação entre consultas individual e em lote, a revalidação de metadados com reaproveitamento da assinatura e a renovação compartilhada após falhas simultâneas.
- `npm run build` e `git diff --check` passaram. O pacote está pronto para o próximo deploy na Vercel. A publicação está pendente. O trabalho ficou no frontend local, com o esquema, as políticas de acesso, as regras de RPG, os arquivos hospedados e as configurações de produção preservados.

## 15. Fase 04 — Consultas e Realtime

### Alterações implementadas

- **Recursos e Tabletop.** O evento de equipe aplica PV, PE e SAN aos cards e à ficha vinculada em memória. O evento da ficha original só é aplicado a vínculos da campanha com o mesmo dono e uma revisão mais nova. A atualização normal mantém o catálogo, os tokens, o mapa e os metadados de imagem. A lista de cenas, o elenco da campanha e os tokens têm leituras separadas. A entrada aguarda a inscrição enquanto possível, com fallback para o caso de atraso, e a reconexão volta a conferir os domínios autorizados. Ações de token que retornam a linha confirmada podem atualizar a tela diretamente.
- **Histórico de dados.** Painel, ficha flutuante e histórico da Central usam o mesmo consumidor por campanha e contexto de autorização. O último consumidor encerra o canal. INSERT completo entra em ordem cronológica e é deduplicado por ID ou pelo par autor/comando. Exclusões da retenção removem entradas conhecidas, com leitura de reposição quando a lista fica incompleta. A ficha flutuante recebe a autorização de mestre da campanha. Mudança de conta e perda de acesso descartam os resultados anteriores e mantêm a RLS como fonte de acesso.
- **Central do Mestre.** A visão geral lê o resumo de participantes e entidades e os convites que exibe. Personagens hidratam as fichas vinculadas sob demanda. Criaturas, NPCs, modelos, histórico e notas privadas são buscados nas abas em que aparecem. As listas preservam a ordenação e a paginação da interface. O histórico aplica eventos completos localmente e relê somente a parte afetada em caso de evento incompleto ou reconexão. O código de anexos de pistas continua fora da navegação ativa da Central.
- **Bibliotecas.** Cards de personagens e campanhas recebem projeções próprias, com cache separado dos registros completos. O retrato continua vindo do vínculo do card. A consulta em lote usa a relação já existente com `media_assets` para retornar somente a capa mais recente de cada campanha. As verificações de exclusões pendentes compartilham cache de até 20 s, invalidado após uma operação local de exclusão. A biblioteca mantém atualizações da listagem sem antecipar inventários não abertos.
- **Criações.** Os cards e pedidos usam campos de resumo. O detalhe abre por ID e consulta somente os dados auxiliares correspondentes ao escopo da Criação. A edição e a incorporação ainda usam o documento completo. As miniaturas continuam com carregamento por proximidade da área visível.
- **Notificações.** O INSERT autorizado de `game_actions` alimenta o aviso e, se o histórico da Central estiver aberto, a mesma informação abastece o histórico. O componente conserva a consulta de recuperação para cargas iniciais, eventos incompletos e reconexões. A conexão Realtime é encerrada quando a conta sai ou muda de identidade. A checagem de conta a cada 60 s e no foco permanece com a frequência anterior.

### Arquivos da Fase 04

| Área | Arquivos |
| --- | --- |
| Histórico, notificações e cache | `src/lib/roll-history.js`, `src/lib/use-roll-history.js`, `src/lib/resource-events.js`, `src/lib/query-cache.js`, `src/components/ResourceNotifications.jsx`, `src/components/character/DicePanel.jsx`, `src/context/AuthContext.jsx` |
| Tabletop e fichas | `src/pages/TabletopPage.jsx`, `src/pages/CharacterPage.jsx`, `src/components/character/CharacterSheet.jsx`, `src/lib/tabletop-scene-sync.js`, `src/lib/campaign-character-links.js` |
| Central e bibliotecas | `src/pages/CampaignPage.jsx`, `src/pages/CampaignDeletionPage.jsx`, `src/pages/Dashboard.jsx`, `src/pages/CreationsPage.jsx`, `src/lib/mesa-queries.js`, `src/lib/creation-repository.js`, `src/lib/private-image-cache.js` |
| Regressões | `tests/roll-history.test.mjs`, `tests/campaign-team-cache.test.mjs`, `tests/query-cache.test.mjs`, `tests/private-image-cache.test.mjs`, `tests/token-gallery-retention-db.test.mjs` |

### Método das medições

A linha de base é o build local após a Fase 03. Rodei os builds de produção anterior e final no Chrome headless com REST, RPC, Functions e Storage simulados em localhost e o protocolo Realtime atendido por uma fixture WebSocket. O Chrome executou o SDK Supabase e as rotas reais. A fixture introduziu atrasos fixos de 25 ms para REST, 35 ms para assinatura e 55 ms para imagens. A tabela registra uma execução comparável por versão e conta corpos de resposta REST, RPC, Functions e assinaturas até 620 ms depois de aparecer o conteúdo ou de disparar a ação. Os bytes excluem cabeçalhos, WebSocket, arquivos estáticos e mídia. As diferenças contam apenas o que chegou ao servidor da fixture.

### Resultados antes e depois

Os quatro números da coluna de requisições seguem a ordem REST / RPC / Edge Function / assinatura. O tempo vai até o conteúdo aparecer nos fluxos de navegação e rolagem. Para foco, recursos e reconexão, mede até a última resposta HTTP. O travessão indica ausência de resposta HTTP ou de uma tela comparável.

| Cenário | Requisições antes → depois | Bytes antes → depois | Tempo antes → depois, ms |
| --- | --- | ---: | ---: |
| Biblioteca de personagens | 6/0/0/1 → 6/0/0/1 | 18.845 → 18.530 | 935 → 2.631 |
| Primeira ficha pessoal | 10/0/0/1 → 11/0/0/1 | 217 → 717 | 473 → 1.464 |
| Biblioteca de campanhas do mestre | 4/0/1/1 → 4/0/1/1 | 596 → 624 | 1.020 → 1.925 |
| Central após a biblioteca | 9/1/1/0 → 3/1/0/0 | 900 → 324 | 158 → 326 |
| Tabletop do mestre após a Central | 20/1/0/2 → 12/1/0/2 | 69.787 → 67.560 | 502 → 932 |
| Tabletop frio do jogador | 22/0/0/2 → 14/0/0/2 | 69.604 → 67.664 | 1.254 → 1.792 |
| Retorno de foco recente no Tabletop | 9/0/0/0 → 1/0/0/0 | 1.856 → 134 | 283 → 31 |
| Primeira troca A → B | 9/0/0/1 → 5/0/0/1 | 49.574 → 48.656 | 528 → 568 |
| Retorno B → A | 9/0/0/0 → 5/0/0/0 | 49.526 → 48.601 | 422 → 443 |
| Recebe atualização de PV | 6/0/0/0 → 0/0/0/0 | 1.315 → 0 | 296 → — |
| Recebe atualização de PE | 6/0/0/0 → 0/0/0/0 | 1.449 → 0 | 297 → — |
| Recebe atualização de SAN | 6/0/0/0 → 0/0/0/0 | 1.601 → 0 | 299 → — |
| Recebe rolagem pública | 1/0/0/0 → 0/0/0/0 | 297 → 0 | 156 → 17 |
| Reconexão após fechar o WebSocket | 20/0/0/0 → 9/0/0/0 | 5.014 → 2.331 | 1.637 → 1.303 |
| Abre ficha flutuante e segundo painel de dados | 8/0/0/0 → 13/0/0/1 | 1.404 → 1.198 | Colisão → ambos abertos |
| Biblioteca de Criações | 17/0/0/0 → 16/0/0/0 | 21.168 → 1.893 | 826 → 1.040 |
| Abre o detalhe de uma Criação | 5/0/0/0 → 3/0/0/0 | 20.682 → 1.286 | 81 → 115 |

No fluxo de recursos, cinco leituras de cena e fichas e uma consulta das últimas ações foram eliminadas por evento. Os três eventos esperados continuaram chegando em cada atualização simulada. O INSERT da rolagem chegou uma vez em cada versão. Ao publicar duas cópias extras no build final, os dois painéis mantiveram uma única entrada e zero refetches. Para a reconexão, o build final fez uma leitura do histórico de rolagens mais as verificações autorizadas de campanha, cena, equipe, lista de fichas, NPCs, tokens e notificações.

O custo da primeira ficha pessoal aumenta em uma leitura do documento completo. Na fixture pequena, a biblioteca transferiu 315 B a menos e a abertura da ficha acrescentou 500 B. Em outra execução com 20 fichas e três capas históricas, a carga da biblioteca mediu **285.992 → 21.094 B**, com sete requisições em ambas as versões. A resposta que lista personagens passou de 123.640 para 2.723 B e a requisição de capas passou de 144.173 para 192 B. A primeira ficha da mesma amostra continuou custando uma leitura adicional. O detalhe de Criação lê o ID antes de pedir os dados de compartilhamento relevantes, o que reduz bytes e acrescentou 34 ms no ensaio. As aberturas frias variaram entre execuções e foram mais lentas na execução final mostrada. A redução de consultas e bytes é o resultado confirmado para esses fluxos. Os tempos da amostra não sustentam uma conclusão geral sobre a velocidade de abertura.

| Contexto | Canais / filtros antes | Canais / filtros depois |
| --- | ---: | ---: |
| Biblioteca de personagens ou campanhas | 2 / 2 | 2 / 2 |
| Central, visão geral | 2 / 3 | 2 / 3 |
| Tabletop do mestre | 5 / 10 | 5 / 9 |
| Tabletop do jogador | 5 / 9 | 5 / 8 |
| Tabletop, ficha flutuante e dados abertos | Colisão no segundo consumidor | 6 / 9, com um único canal de dados |
| Contexto do navegador desmontado | 0 / 0 | 0 / 0 |

Na linha de base, o SDK rejeitou a adição de callbacks ao canal já inscrito e desmontou a tela. As oito leituras daquela linha cobrem a tentativa interrompida. No build final, a ficha completou as leituras do próprio conteúdo. Fechar o painel da ficha conserva o canal de dados da mesa enquanto a mesa o utiliza.

### Testes, publicação e limitações

- `npm test` passou com 323 testes. Os testes PostgreSQL locais cobriram a visibilidade de rolagens públicas e reservadas para mestre e jogador, perda de associação à campanha, tokens secretos, vínculos, exclusão de cena e persistência de transformações. Os testes do coordenador de escrita cobriram atualização otimista, revisão, autosave, conflito, falha e reenvio idempotente. Os testes novos também verificaram deduplicação, retenção, reconciliação do histórico e separação do cache de edição.
- Em dois contextos Chrome simultâneos, a ação de PV apareceu na ficha antes da resposta da função e chegou aos cards do mestre e do jogador. Depois que os painéis estavam carregados, essa ação gerou uma invocação de `game-action` e zero REST. A transformação de token recebida continuou gerando zero REST. As duas sessões conferiram rolagem pública, isolamento da rolagem e do token reservados, trocas rápidas de cena, recuperação de uma rolagem perdida e remoção do mapa e do histórico após perda de acesso. No logout, o navegador iniciou o fechamento das conexões antigas e abriu uma nova sessão para a outra conta. A confirmação do fechamento pelo transporte hospedado fica fora da fixture.
- `npm run build` e `git diff --check` passaram. A publicação pelo fluxo habitual da Vercel está pendente. Nenhuma migração é necessária. O esquema, as políticas RLS, a retenção existente, as funções de backend e a configuração de deploy foram preservados.
- A validação local cobre o navegador, o protocolo do SDK sobre uma fixture e as políticas reais no PostgreSQL local. A entrega do Realtime hospedado, a latência e o egress de produção permanecem fora da medição. Um teste de homologação com dois perfis autorizados deve conferir reconexão, revogação e aplicação das políticas antes da publicação. Os resultados da fixture não são uma projeção de consumo mensal.

## 16. Fase 05 — Acervo existente e conclusão

### Inventário atualizado em 25/11/2026, 15h36 (Brasília)

A produção foi consultada apenas para listar metadados, a presença de miniaturas e as referências do catálogo. A coleta usou 25 requisições e 433.717 B de respostas decodificadas. Duas sondagens de permissão acrescentaram 444 B. Zero arquivos de imagem foram baixados de produção. A execução local não alterou registros nem objetos hospedados.

| Indicador | Inventário inicial | Fase 05 |
| --- | ---: | ---: |
| Objetos físicos | 92 | 102 |
| Bytes no bucket | 55.274.469 | 65.384.965 |
| Registros de mídia | 88 | 98 |
| PNGs | 55 | 58 |
| Bytes em PNG | 51.468.693 (93,1%) | 60.587.279 (92,66%) |
| WebPs | 37 | 44 |
| Retratos pessoais | 18 | 18 |
| Retratos pessoais sem miniatura | 10 | 10 |
| Mapas vinculados | 1 | 4 |
| Imagens de campanha sem vínculo direto observado | 4 | 4 |
| Objetos sem registro correspondente | 4 | 4 |
| Cópias adicionais suspeitas por tamanho e ETag | 13 | 13 |

Todos os 98 registros de mídia tinham um objeto listado com tamanho correspondente. O inventário cruzou personagens, fichas de campanha, cenas, tokens, NPCs, pistas, Criações, instâncias, históricos e manifests visíveis de exclusão. A chave usada recebeu `42501` ao consultar `tabletop_team_status` e `legacy_character_backups`. A fila `private.tabletop_image_cleanup` fica fora do esquema público. As referências de retrato observadas nas fichas estão documentadas no relatório, com cobertura parcial para cards da equipe e backups legados. [Inventário detalhado, em diretório local privado](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase05/inventario-producao.json>)

### Candidatos e classificação

| Prioridade | Evidência e escopo |
| --- | --- |
| Mapa atualmente ativo | `33e7d457`, PNG de 3.125.177 B, cena 1.536 × 1.024. É o primeiro candidato para um teste individual autorizado. |
| Mapas de cenas preparadas | `be10ff2a` com 3.102.481 B, `3c912e4b` com 3.078.113 B e `2f6c573a` com 2.937.992 B. Os quatro mapas vinculados somam 12.243.763 B. |
| Retratos pessoais sem miniatura | Dez PNGs somam 20.309.105 B. Nove têm referência observada em ficha. Priorizar `ca27867e` (2.437.213 B) e `461bea3b` (2.386.977 B). O inventário lista também `079ea5cb`, `1ddb77f8`, `40b45825`, `a3447f00`, `226a3980`, `7c340284`, `88821fa4` e o reutilizável `cad44c9a`. |
| Capas | Quatro capas de campanha em WebP, sem miniatura. `a1671e4d` é a atual e as outras três são histórico do acervo. As quatro capas de cena já têm miniatura. Candidatas a miniatura quando visualmente útil, com os WebPs completos preservados. |
| Tokens | Priorizar PNGs ativos de maior tamanho, como `371614a8` (394.981 B), `178ce9ba` (359.546 B) e `2609b5e4` (358.162 B), após avaliar economia e alpha. Há 43 tokens com uso observado e 20 reutilizáveis. Galerias e chaves Base, Combate e Caído foram consideradas. |
| Revisão manual | `471a3e51`, `05135ba2`, `60c365ef` e `dac7dae6` somam 11.806.457 B e têm registro de mídia de campanha, com vínculo de uso direto ausente nas fontes consultadas. |
| Possíveis órfãos | `b3bf5b92`, `208fbf3a`, `d1cbecf6` e `044e4628` somam 3.022.447 B. Não têm correspondência no catálogo ou nas referências acessíveis. A fila privada e os backups pendentes de verificação impedem concluir que são órfãos. Órfãos confirmados nesta fase, zero. |

Os 12 grupos de ETag/tamanho incluem 13 cópias adicionais suspeitas. Quatro grupos compartilham a mesma combinação de titular, visibilidade, alvo e slot no catálogo. Os oito restantes cruzam contextos. A lista privada contém os caminhos completos. Em arquivos locais, o comando `hash` confirmou duas cópias de token com SHA-256 igual e titulares diferentes. A utilidade do hash é confirmar conteúdo. Nenhuma unificação ou exclusão faz parte da ferramenta.

### Ferramenta e integridade

`scripts/maintain-images.mjs` executa o inventário, a simulação, a verificação de hashes, a promoção e a reversão de um plano. A simulação processa um a cinco arquivos selecionados e usa o mesmo codec Canvas do editor, em Chromium local. O asset já armazenado entra com o tamanho decodificado e sem enquadramento adicional. WebP precisa economizar pelo menos 15% e 16 KiB em mapas, ou 15% e 8 KiB nas demais imagens. Alpha, cor e bordas são conferidos antes de propor troca. PNG animado fica preservado. Arquivos WebP existentes conservam a versão completa, com opção de miniatura ausente. Miniaturas usam o perfil existente e respeitam 64 KiB. O modo `hash` calcula SHA-256 e informa o contexto, sem modificar conteúdo.

A promoção usa o caminho gerado já existente no esquema, com o mesmo `media_assets.id`, titular, alvo, slot e visibilidade. Alterar MIME e tamanho do catálogo muda a extensão para `.webp` em uma única atualização condicional. Assim a operação preserva FKs, JSON que referencia o ID, dimensões lógicas do mapa, snapshots e transformações. Referências literais de caminho precisam de revisão e bloqueiam a troca automatizada. Um WebP ativo nunca é sobrescrito para permitir outra compressão no mesmo caminho. A fila privada e os backups legados são conferidos por um SQL local de leitura antes de autorizar a troca. Nenhuma migração é necessária.

O plano guarda o original, o candidato e hashes. Na execução, a ferramenta confere o bucket privado e o original, registra os metadados de backup, envia com `upsert=false`, relê o destino e só então muda o catálogo. A troca mantém o primeiro arquivo no Storage privado para recuperação administrativa. O caminho ativo segue as políticas existentes de acesso e o caminho anterior continua recuperável via backup e rollback. A ferramenta não apaga arquivos. Cada etapa confirmada fica em `journal.jsonl`. Em uma falha parcial, repetir o plano verifica o destino existente e o catálogo antes de avançar. Se houver divergência de hash ou mudança concorrente no catálogo, a operação para e conserva o original.

O caminho diferente se torna uma nova chave no cache da Fase 03. Para verificação imediata após a troca, recarregue a aba que exibe o asset. A navegação dentro da mesma aba pode reutilizar os metadados pelo TTL de 60 s. URLs já emitidas vencem em até 120 s. Nenhuma ação global de purge é necessária. Em miniatura, o caminho completo fica intacto e o catálogo só recebe a prévia se o campo ainda estiver nulo.

### Comandos de inventário e simulação

Execute no diretório do MESA com Node 24 e um Chromium instalado. Os relatórios e os binários ficam fora do repositório. O parâmetro `--browser` aceita o caminho executável quando o navegador instalado fica fora dos locais padrão. A simulação normalmente lê apenas cópias locais, organizadas em `<uploaded_by>/<asset-id>.<ext>`. `--file` aceita uma cópia autorizada indicada diretamente ao selecionar um único asset. O download opcional de um pequeno conjunto exige `--download`, a chave local e autorização para acessar os bytes. Ele não foi usado na produção nesta fase.

```powershell
$work = Join-Path $env:LOCALAPPDATA 'MESA\maintenance\phase05'
$files = Join-Path $work 'originais-autorizados'
$jobs = Join-Path $work 'planos'
$inventory = Join-Path $work 'inventario-producao.json'

# Para atualizar metadados em uma nova coleta autorizada
$result = node --env-file=.env.admin.local scripts/maintain-images.mjs inventory --work-dir $work | ConvertFrom-Json
$inventory = $result.file

# Um mapa de cada vez, lendo a cópia local
$simulation = node scripts/maintain-images.mjs simulate --inventory $inventory --files $files --work-dir $jobs --category map --limit 1 | ConvertFrom-Json

# Até três retratos por vez no procedimento inicial
node scripts/maintain-images.mjs simulate --inventory $inventory --files $files --work-dir $jobs --category personal-without-thumbnail --limit 3

# Validar os dois primeiros caminhos do primeiro grupo com cópias locais
$group = (Get-Content -Raw $inventory | ConvertFrom-Json).duplicates[0]
node scripts/maintain-images.mjs hash --inventory $inventory --files $files --work-dir $jobs --path $group.paths[0] --path $group.paths[1] --limit 2
```

As opções `--id`, `--path` e `--category` podem ser repetidas. Os nomes de categoria são `map`, `portrait`, `personal-without-thumbnail`, `token`, `cover`, `sceneCover`, `creation`, `clue`, `other` e `unregistered`. A última se aplica à análise de hash de objetos sem catálogo. Ao exceder a seleção explícita, o script pede um limite coerente em vez de omitir IDs. Compare `original.*`, `optimized.webp` e `thumbnail.webp` em `plan.json` e em uma visualização no tamanho real, com zoom e fundo transparente quando pertinente.

### Execução futura, backup e recuperação

Os comandos desta subseção são para uma manutenção futura e explicitamente autorizada. Para escolher o plano, use um resultado da simulação com candidato e aprovação visual. Copie o diretório do plano para uma segunda localização privada antes da execução. Preserve o original local e seu SHA-256. Em uma janela de manutenção, use uma identidade PostgreSQL já autorizada para executar o SQL de leitura gerado pelo `coverage-sql`. Salve somente o objeto JSON da coluna `evidence` como `coverage.json`. O resultado deve ser do mesmo projeto, asset e caminhos, sem ocorrência literal no backup legado ou na fila privada. Use a evidência em até 30 minutos e suspenda a edição concorrente dos vínculos desse asset durante a operação.

```powershell
$choice = $simulation.results[0]
$plan = Get-Content -Raw $choice.plan | ConvertFrom-Json
$coverageSql = Join-Path $work 'coverage.sql'
$evidence = Join-Path $work 'coverage.json'
node scripts/maintain-images.mjs coverage-sql --plan $choice.plan | Set-Content -Encoding utf8 $coverageSql

$approved = @('--plan', $choice.plan, '--confirm', $choice.id, '--approve', $choice.approve, '--allow-hosted', $plan.origin)

# Após autorização, evidência fresca e backup
node --env-file=.env.admin.local scripts/maintain-images.mjs apply @approved --change full --evidence $evidence
node --env-file=.env.admin.local scripts/maintain-images.mjs status --plan $choice.plan

# Se a validação pós-troca falhar, verifique o hash do original e use evidência atualizada
node --env-file=.env.admin.local scripts/maintain-images.mjs rollback @approved --change full --evidence $evidence
```

Para uma miniatura, monte `$approved` com o resultado do respectivo retrato e use `node --env-file=.env.admin.local scripts/maintain-images.mjs apply @approved --change thumbnail`. Abra a biblioteca, o card de equipe e a ficha completa conforme a autorização do asset. O rollback completo restaura MIME e tamanho para reativar o arquivo anterior e mantém os dois objetos. Para reverter só uma miniatura, `node scripts/maintain-images.mjs thumbnail-rollback-sql --plan $choice.plan` gera SQL condicional ao SHA-256 e ao mesmo vínculo. Execute-o somente com autorização explícita e confira que a condição retorna exatamente o ID aprovado. Se o original remoto estiver faltando, o rollback para. Recupere o backup em um novo envio no caminho original ausente, com verificação de hash e sem sobrescrever nada, antes de retomar a reversão.

Se uma resposta do upload ou do catálogo se perder, consulte `status` e `journal.jsonl` e repita o mesmo `apply` ou `rollback`, conforme o estado desejado. O plano compara o SHA-256 antes de reutilizar o objeto e só escreve se ainda corresponder aos metadados esperados. Um `running.lock` após interrupção forçada precisa ser liberado somente depois de confirmar que o PID registrado terminou. Conserve o arquivo de backup `metadata-original.json` junto ao plano, mesmo após validar o asset. Confira a cena, galeria, capa ou ficha em uma sessão autorizada e em outra sem acesso ao asset.

### Economia medida em arquivos locais

| Amostra | Dimensões decodificadas | Original → arquivo completo | Redução do corpo da imagem | Miniatura |
| --- | --- | ---: | ---: | ---: |
| Mapa detalhado | 1.600 × 900 | PNG 2.961.763 → WebP 360.104 B | 2.601.659 B (87,84%) | — |
| Mapa com grade e texto fino | 1.600 × 900 | PNG 2.485.904 → PNG 2.485.904 B | 0 B | — |
| Token transparente | 860 × 360 | PNG 145.830 → PNG 145.830 B | 0 B | 7.832 B |
| Retrato | 1.200 × 1.600 | PNG 2.231.599 → WebP 136.522 B | 2.095.077 B (93,88%) | 8.638 B |
| Capa de campanha | 1.920 × 1.080 | PNG 4.272.503 → WebP 440.814 B | 3.831.689 B (89,68%) | 34.216 B |
| WebP otimizado anteriormente | 3.200 × 1.799 | WebP 765.174 → WebP 765.174 B | 0 B | 33.424 B |

O PNG do mapa com linhas finas e o do token permaneceram byte a byte. O mapa, o retrato e a capa aprovados conservam as dimensões da origem. As miniaturas aprovadas passaram pela comparação de alpha com sua referência redimensionada. No retrato da amostra, 8.638 B de miniatura geram 11.520 B de Base64 antes do envelope JSON. No mapa ativo hospedado, a regra exige pelo menos 468.777 B de economia para aceitar um candidato. A economia realizável nesse mapa depende dos bytes e da validação visual. [Comparação visual das amostras locais](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase05/validacao-visual-local.png>)

O **armazenamento físico** do bucket foi medido por listagem. Na substituição, conservar o original faz o armazenamento crescer pelo tamanho do novo objeto. Por exemplo, o mapa local ficaria com 3.321.867 B somando as duas versões enquanto o original é preservado. A **transferência ao abrir** esse mapa cairia 2.601.659 B por download efetivo da versão completa no cenário da amostra, antes de qualquer efeito de cache. Uma miniatura acrescenta Base64 ao catálogo REST e pode evitar o GET completo quando apenas o card é exibido. O **egress contabilizado pelo Supabase** depende dos downloads reais, da classe de cache, das respostas REST e dos demais serviços. Nenhuma redução de armazenamento ou economia mensal em produção foi medida nesta fase.

### Consolidação das cinco fases

| Fase | Resultado verificado |
| --- | --- |
| 01 · Auditoria | Inventário inicial de 92 objetos e 55.274.469 B. Gargalos mapeados em mídia, consultas de cena e histórico. |
| 02 · Pipeline | Mural do frontend com 21.058.857 → 765.174 B (96,37%). Mapas, tokens e miniaturas passaram pelas amostras locais. |
| 03 · Cache de imagens | Retorno à cena A, 2 → 0 downloads de imagem e 1.021.090 → 49.943 B de corpos no cenário local (95,11%). |
| 04 · Consultas e Realtime | PV, PE e SAN com 6 → 0 REST por evento. Rolagem com 1 → 0. Foco recente com 9 → 1 e reconexão com 20 → 9. A amostra de biblioteca com 20 fichas caiu de 285.992 para 21.094 B. |
| 05 · Acervo existente | 102 objetos e 65.384.965 B inventariados. Ferramenta de seleção, simulação, comparação, backup, retomada, promoção e reversão validada localmente. Nenhum arquivo hospedado foi alterado. |

### Validação integrada e publicação

- **Artes e uploads.** O Chromium executou a simulação real dos arquivos, comparou as dimensões e gerou as miniaturas acima. O build do aplicativo rejeitou um PNG corrompido no editor e abriu a prévia de um arquivo válido em seguida. Os testes cobriram uploads novos, fase de confirmação e falhas parciais. O servidor local da CLI confirmou um upload, três escritas de catálogo (promoção, rollback e miniatura), zero exclusões e o hash do arquivo original preservado. Repetir a miniatura aplicada retornou o estado existente.
- **Sessão de RPG.** Mestre e jogador simultâneos no build final confirmaram quatro gestos reais de token (movimentação, escala, rotação e espelhamento), troca rápida de cenas e retorno ao mapa anterior com zero downloads desse mapa. O PV apareceu de forma otimista e chegou aos dois cards com uma chamada da função e zero REST. Os fluxos de PE/SAN, autosave, conflitos, ficha flutuante, histórico e exclusão de cenas ficaram cobertos também pelas regressões e pelos resultados da Fase 04. O navegador recuperou uma rolagem após reconectar, preservou tokens e resultados reservados, removeu os dados da campanha quando o acesso foi revogado e abriu a sessão seguinte após logout. O teste do PostgreSQL confirmou que publicar e reverter o caminho do mapa conserva o ID, as dimensões e a RLS.
- **Verificação de publicação.** `npm test` passou com 327 testes, `npm run build` produziu o bundle de produção e `git diff --check` passou. Comparei a credencial administrativa local com os arquivos candidatos e o bundle sem exibi-la. A verificação encontrou zero ocorrências e zero artefatos de manutenção no Git. `.env.admin.local`, outros arquivos de ambiente local e `dist` estão ignorados. `npm ls --depth=0` passou e os manifests de dependências, as migrações e `vercel.json` ficaram sem alterações.
- **Entrega.** O frontend está pronto para o fluxo habitual de publicação na Vercel, que segue pendente. A publicação do frontend usa as configurações e o esquema existentes. A manutenção de arquivos hospedados é uma operação separada que exige aprovação, backup e verificação das fontes privadas antes de uma promoção. O teste de homologação deve abrir a biblioteca e uma cena com mestre e jogador, conferir o histórico antes e depois da reconexão e verificar casos de revogação. Latência, egress e entrega do Realtime hospedado continuam fora da medição local.

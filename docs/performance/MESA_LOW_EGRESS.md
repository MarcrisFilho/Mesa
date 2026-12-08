# MESA LOW EGRESS

Política permanente de desenvolvimento do MESA, estabelecida em 02/12/2026. O objetivo é economizar transferência, requisições, armazenamento e processamento mantendo as funcionalidades, a consistência e a qualidade visual. A arquitetura permanece em React, Vite, Supabase e Vercel, com preferência pelas franquias gratuitas e sem depender de Cloudflare ou serviços adicionais. Os [orçamentos técnicos](NETWORK_BUDGETS.md) orientam o desenvolvimento. O [checklist](OPTIMIZATION_CHECKLIST.md) orienta a implementação e a entrega.

Segurança e autorização precedem qualquer economia. Preserve RLS, autenticação, validações de servidor e permissões de campanha. Reutilize dados válidos, carregue sob demanda, deduplique operações e aplique atualizações granulares. Compare o impacto antes e depois e mantenha os resultados e a política versionados no Git.

## Regras permanentes

| Regra | Obrigação |
| --- | --- |
| MESA-E01 | Não baixar novamente conteúdo inalterado e autorizado sem necessidade. |
| MESA-E02 | Todo upload de imagem deve passar pelo processamento adequado à categoria antes de chegar ao Storage. |
| MESA-E03 | Componentes compactos devem utilizar miniaturas ou bytes disponíveis e autorizados, evitando baixar imagens integrais desnecessariamente. |
| MESA-E04 | Evitar `SELECT *` e projeções amplas sem justificativa. |
| MESA-E05 | Não consultar dados de telas fechadas, abas inativas ou recursos não utilizados, salvo necessidade funcional demonstrável. |
| MESA-E06 | Não duplicar consultas equivalentes entre componentes. |
| MESA-E07 | Não recarregar entidades completas quando uma atualização granular segura for suficiente. |
| MESA-E08 | Evitar invalidações globais de cache causadas por alterações locais. |
| MESA-E09 | Não introduzir polling sem necessidade comprovada. |
| MESA-E10 | Não gravar alterações que não modificam o estado. |
| MESA-E11 | Não transferir informações privadas para usuários não autorizados. |
| MESA-E12 | Não manter inscrições Realtime abandonadas ou desnecessariamente duplicadas. |
| MESA-E13 | Não retornar registros completos em operações que precisam apenas de confirmação ou campos específicos. |
| MESA-E14 | Históricos e coleções potencialmente grandes devem utilizar paginação ou carregamento incremental. |
| MESA-E15 | Catálogos estáticos não privados devem permanecer no bundle da aplicação quando tecnicamente apropriado. |
| MESA-E16 | Não aumentar o consumo de funcionalidades existentes sem justificativa mensurável. |
| MESA-E17 | Não contratar serviços externos sem autorização. |
| MESA-E18 | Não criar telemetria que gere consumo desproporcional. |
| MESA-E19 | Não sacrificar segurança, precisão, estabilidade ou qualidade visual para economizar Egress. |
| MESA-E20 | Toda nova funcionalidade que utilize rede deve documentar seu impacto. |
| MESA-E21 | Separar metadados leves de conteúdos grandes, incluindo imagens em Base64, JSON extensos e históricos. |
| MESA-E22 | Não executar testes de carga em produção. |
| MESA-E23 | Preservar as otimizações existentes. |
| MESA-E24 | Não utilizar conteúdo em cache como prova de autorização atual. |
| MESA-E25 | Medir antes e depois de cada otimização relevante. |
| MESA-E26 | Não aumentar automaticamente a duração de URLs assinadas para contornar problemas de cache. |
| MESA-E27 | Não repetir operações de escrita sem garantir idempotência ou proteção contra efeitos duplicados. |
| MESA-E28 | Não realizar consultas ou downloads apenas porque um componente React renderizou novamente. |
| MESA-E29 | Reutilizar os serviços, hooks, caches e resolvedores de mídia centralizados antes de criar novos mecanismos. |
| MESA-E30 | Separar requisições do navegador, operações de servidor, comandos SQL internos e mensagens Realtime nas medições. |
| MESA-E31 | Toda alteração de mídia deve preservar versionamento, invalidação e possibilidade de rollback. |
| MESA-E32 | Não criar otimizações especulativas cuja complexidade seja superior ao benefício comprovado. |

## Imagens e Storage

Prepare bytes e variantes no navegador, quando viável, com os perfis de [processamento](../../src/lib/image-profiles.js), o [editor](../../src/components/ImageUploadEditor.jsx) e o [fluxo de upload](../../src/lib/image-upload.js). Use o [resolvedor de mídia privada](../../src/lib/private-image-cache.js) para exibição e atualize as referências só após a confirmação do upload. Preservar a versão anterior e invalidar a versão substituída são condições para rollback.

| Uso | Contrato |
| --- | --- |
| Retratos e capas de campanhas ou cenas | Gere a miniatura adequada ao perfil. Use-a em cards, barras laterais e listas. Abra a versão integral quando precisar da resolução. Preserve o enquadramento. |
| Tokens | Preserve canal alpha, proporção, dimensão lógica e contornos. Gere miniaturas quando apropriado. Carregue o estado em uso e solicite outras variantes sob demanda. |
| Mapas | Preserve resolução útil, proporção, grade, textos, portas e coordenadas. Carregue os mapas necessários e reutilize bytes de versões autorizadas. Alterações mecânicas de personagens não justificam nova transferência do mapa. |
| NPCs e criaturas | Use o perfil de retrato ou token conforme a função da imagem e respeite as regras de revelação. |
| Pistas e documentos | Preserve legibilidade. Respeite revelação, escopo e autorização antes de carregar qualquer variante. Carregue integrais autorizadas sob demanda. |
| Itens, Criações e imagens personalizadas | Use o perfil correspondente ao uso, preservando proporção, arte e transparência. Separe miniatura e original quando o perfil oferecer as duas versões. |

Priorize WebP quando a economia e a qualidade forem demonstradas. Preserve PNG quando o asset exigir. Avalie AVIF somente pela economia medida, compatibilidade e custo de processamento. Faça uma conversão a partir da origem apropriada e evite reconversões sucessivas. Os [perfis atuais](../image-upload.md) e o [relatório das Fases A e B](../arquivo/RELATORIO_EGRESS_MESA_V2.md) dão contexto para manter qualidade e vínculos.

## Cache e autorização

Preserve o carregamento eficiente da Fase A, os assets otimizados da Fase B e a implementação da Fase C. O cache em memória usa deduplicação de Promises, reutilização de bytes, Object URLs, versionamento, controle de concorrência e invalidação granular. Use usuário, campanha, contexto, variante e versão na identidade do cache. URLs assinadas são temporárias. Antes de exibir bytes reutilizados, siga os controles atuais de autorização e versão do resolvedor.

A persistência IndexedDB da Fase C está ativa em produção para mapas elegíveis de cenas compartilhadas. Preserve a autorização e a validação de versão antes do reaproveitamento. Qualquer ampliação de escopo exige análise específica de segurança. Revogação, troca de conta e logout exigem limpeza ou invalidação compatível com a política de cada camada, inclusive de trabalho em voo e Object URLs.

A Fase C2 está ativa no build de produção pela flag independente `VITE_PERSIST_PRIVATE_IMAGES_C2`, desligada por padrão em outros builds. O mestre pode conservar mapas de sua campanha enquanto o vínculo continuar autorizado, inclusive em preparação. O jogador permanece sujeito à autorização da cena ativa compartilhada. A expansão admite binários de retratos e tokens próprios, equipamentos com Criação acessível e mídia do mestre no editor de NPC ou em Criações privadas de NPCs e criaturas, quando o vínculo pode ser confirmado. Capas embutidas, imagens com visibilidade temporária no Tabletop, pistas e documentos secretos seguem o fluxo existente sem gravação no IndexedDB. As permissões permanecem sob RLS e as URLs assinadas ficam em memória.

Avalie cache frio, quente e expirado, reconexão, F5, remontagem, troca de conta, logout, revogação, substituição de conteúdo e pressão de capacidade. Mantenha as revalidações necessárias para segurança e consistência.

## Leituras e escritas

Projeções explícitas, filtros, agrupamento, paginação, cache compartilhado, consultas condicionais e respostas mínimas são preferíveis para leituras. Investigue N+1 em coleções de personagens, NPCs, itens, rituais, cenas e tokens. Reutilize estado válido e dados já carregados. Avalie índices e RPCs com evidência da consulta, do plano e do volume. Configure `staleTime`, `gcTime`, `refetchOnMount`, `refetchOnWindowFocus` e `refetchOnReconnect` por domínio, conforme os requisitos de consistência.

Planeje debounce para texto e agrupamento de alterações compatíveis. Suprima escritas idênticas, proteja contra duplo clique e faça a persistência definitiva ao concluir um movimento. Use controle de revisão, idempotência e atualização otimista com rollback quando aplicável. Retorne apenas os campos necessários. Preserve ordem causal e validação individual quando a operação exigir. Rolagens, consumo de recursos e ações críticas mantêm a autoridade do servidor.

## Realtime

Documente a finalidade, consumidores, escopo, filtros, projeções, momento de inscrição, cleanup e comportamento de reconexão de cada canal. Reutilize canais compatíveis, agrupe eventos seguros e aplique alterações granulares. Meça o fan-out por ação e o refetch que o evento provoca.

Separe gestos locais, mensagens temporárias e estado durável. Um arrasto de token pode atualizar a posição localmente, transmitir estado temporário se houver necessidade comprovada e confirmar a posição ao soltar. Preserve fluidez e precisão. Avalie Broadcast privado somente com evidência de ganho e autorização compatível. A escolha entre Postgres Changes e Broadcast depende do fluxo e da medição.

## Edge Functions e autenticação

Valide entradas, conta, escopo e permissões. Reutilize resultados internos, meça chamadas redundantes e retorne só o necessário. Mantenha logs úteis e sem segredos. Use download direto autorizado do Storage quando o binário não precisar transitar pela função. Preserve lógica crítica no servidor. Consolide funções ou consultas apenas quando medição, limites de responsabilidade e semântica justificarem.

Meça a invocação do navegador, as operações internas e SQL do servidor, o tráfego Auth e as mensagens Realtime como camadas independentes. Mantenha o refresh e as validações necessários à segurança.

## Catálogos e assets estáticos

Use bundle ou assets estáticos sob demanda para ícones, fontes, elementos de interface, regras, atributos, perícias, condições, equipamentos, rituais, modificações e maldições quando a informação for pública, legitimamente distribuível e a medição justificar. Considere tamanho de chunks, carregamento inicial e frequência de alteração. Use referências e dados específicos na ficha para evitar cópias de catálogos inteiros. Dados personalizados, secretos ou sujeitos a autorização ficam protegidos. Imagens privadas ficam fora do GitHub e da Vercel.

## Validação e exceções

Use as fixtures e os benchmarks locais do repositório. Compare o mesmo roteiro, papel, conjunto de dados e estado de cache. Registre a origem da evidência, o impacto de recursos e resultados de segurança. Diferencie Egress informado pelo provedor, bytes de corpos, transferência HTTP, volume WebSocket e volume interno do banco. A coleta deve ser local ou exportada com dados sensíveis removidos. Para exceções, registre a regra, ação, motivo, resultado medido, alternativa avaliada e condição de revisão nos [orçamentos](NETWORK_BUDGETS.md) ou no relatório de impacto.

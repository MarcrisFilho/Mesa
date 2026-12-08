# MESA — Auditoria de Egress, cache e armazenamento

Auditoria em 01/12/2026, horário de Brasília. Código analisado em `cf447a6`. Sessão prevista para quinta-feira, 03/12/2026, à noite. MB e GB são decimais nas estimativas e tabelas de tráfego. Limites de código em MiB têm base binária.

## 1. Resumo executivo

**O principal problema comprovado é a entrega de imagens privadas, sobretudo originais legados em superfícies que aceitam miniatura.** Em 28/11 o Storage representou 596,793 MB, cerca de 91,4% do volume diário combinado. Na amostra de 24 horas, todos os 18 GETs de objetos assinados retornaram 200/MISS. O retrato **Viktor Drakven** (`40b45825`, PNG de **2.166.995 B**, sem miniatura) responde por **6,501 MB e 55,2%** dos bytes dessa amostra. O renderizador comum usa o original quando a miniatura está ausente. A criação de URLs diferentes para o mesmo arquivo também permite novas transferências em remontagens, retorno a cenas, F5 e reabertura do navegador. A expiração por si só não altera a imagem montada. A participação exata de cada fluxo em todo o ciclo permanece aberta.

O painel da organização mostrou dois projetos. **Hub-de-Estudos está pausado e apresentou 0 GB de egress e 0 GB de cached egress no ciclo**. A organização apresentava 4,52 GB de egress e 0,112 GB de cached egress. A outra aplicação não explica o consumo observado, à precisão disponível no painel.

Para quinta, a ordem é **corrigir o fallback compacto onde houver ganho validado, gerar a miniatura de Viktor, otimizar somente mapas e retratos confirmados no roteiro e homologar com mestre e jogador**. O Bar Bode Rouco já está otimizado e fica como controle. Para o longo prazo, adotar **cache persistente privado com autorização recente e revisão estável**. Se as medições pós-correção ainda apontarem risco de franquia, pilotar **R2 Standard privado** com download direto e rollback por asset. Uma migração completa, uploads R2 e cache persistente amplo ficam fora da janela de quinta.

## 2. Métricas reais

| Indicador | Leitura fornecida | Limite ou franquia informada |
| --- | ---: | ---: |
| Egress sem cache | 4,52 GB | 5 GB |
| Cached Egress | 0,112 GB | 5 GB |
| Database Size | 0,039 GB | 0,5 GB |
| Storage Size | 0,054 GB | 1 GB |
| Log Ingestion | 0,371 GB | 1 GB |
| Log Query | 3,693 GB | 100 GB |
| Conexões Realtime simultâneas no pico | 10 | 200 |
| Mensagens Realtime | 12.771 | 2.000.000 |
| Invocações de Edge Functions | 952 | 500.000 |
| Usuários ativos mensais | 6 | 50.000 |

O ciclo do painel vai de **06/11 a 06/12/2026**. A leitura independente de 01/12 confirmou os valores apresentados acima com uma atualização de **Log Query para 8,148 GB**. O painel avisa que a atualização de uso pode levar até uma hora. A margem nominal é 480 MB, sujeita a arredondamento e ao atraso do painel.

| Serviço em 28/11 | Volume registrado | Participação aproximada |
| --- | ---: | ---: |
| Storage | 596,793 MB | 91,4% |
| PostgREST | 48,378 MB | 7,4% |
| Realtime | 7,626 MB | 1,2% |
| Auth | 349,517 KB | <0,1% |
| Edge Functions | 110,879 KB | <0,1% |

A série diária inclui tráfego cacheado. Esses percentuais se aplicam a 28/11. O total do ciclo abrange Database e APIs, Auth, Storage, Realtime, Edge Functions e outros serviços de saída. O cache na CDN reduz a parcela lançada em egress sem cache. A reutilização local, quando não há transferência de corpo, evita a transferência correspondente. Com 0,112 GB cacheado e 4,52 GB sem cache, o cacheado equivale a cerca de 2,4% do total combinado exibido, sem representar a taxa de HIT do bucket. [Egress e painel](https://supabase.com/docs/guides/platform/manage-your-usage/egress)

## 3. Análise do CSV fornecido

A consulta fornecida usa `Logs → edge_logs` e agrupa GETs por caminho, status e cache. Os sete caminhos correspondem a `/storage/v1/object/sign/mesa-images/…`. Foram **18 respostas 200/MISS**, **11,774 MB** pela soma das linhas arredondadas. Houve zero HIT, 304, 206 e falhas **nas linhas fornecidas**. HEAD, POST de assinatura, acessos atendidos inteiramente no navegador e endpoints fora do filtro não são observáveis nessa amostra. A agregação também perde a hora, a ordem, o token emitido e o dispositivo. A parte anterior do caminho representa o prefixo do objeto, e não o visitante.

A partir dos tamanhos atuais, a soma `n × byte_size` é **11.773.613 B**, praticamente igual ao agregado arredondado. Os sete objetos distintos totalizam **4.326.562 B**. A diferença de **7.447.051 B** entre a soma com multiplicidade e uma única cópia de cada objeto apenas descreve a repetição de caminhos agregados. Ela pode incluir carregamentos legítimos em dispositivos ou sessões distintos. Os quatro arquivos de Viktor somam **9,362 MB** pelos valores arredondados, cerca de **79,5%** da amostra. A amostra inteira equivale a cerca de 2,5% dos 480 MB nominalmente disponíveis.

Para a instrumentação da próxima sessão, salvar agregados em intervalos curtos usando o seletor de tempo do Logs, com UTC documentado e exibição em BRT. Agrupar por hora, método, família de endpoint, status e `cf_cache_status`, mantendo somente o prefixo do ID do asset no relatório. Incluir `cache-control`, contagem de comprimento ausente, presença de `Range/Content-Range`, 304, 206, 4xx, 5xx, DYNAMIC, HIT, MISS e revalidações CDN. Nos clientes de homologação, adicionar identificador aleatório de sessão com escopo ao ensaio e contadores locais de evento, assinatura e asset/revisão. Correlacionar por janela curta, asset e sequência. Só atribuir ao mesmo cliente quando houver correlação determinística. Evitar IP, user-agent cru, URL com query e hash simples de identificador de baixa entropia. A amostra agregada já fornecida é insuficiente para atribuir horários ou tentativas por dispositivo. [Métricas de CDN](https://supabase.com/docs/guides/storage/cdn/metrics)

## 4. Identificação dos sete assets

A coleta usou o mesmo inventário da Fase 05, listagem de metadados do Storage e projeções direcionadas no PostgREST. Os prefixos identificam os registros sem reproduzir caminhos privados completos. Todos os sete caminhos estão registrados no catálogo, têm objeto físico e estavam **sem miniatura** no momento da coleta. Para mapa, a ausência de miniatura é esperada.

| ID | Objeto e vínculo confirmado | Bytes | Formato | GETs | MB no CSV |
| --- | --- | ---: | --- | ---: | ---: |
| `40b45825` | Retrato da ficha pessoal de **Viktor Drakven**, referenciado em `modules.mesa_editor_v1.portrait_asset_id`. Há vínculo vivo de jogador com A Obsessão. | 2.166.995 | PNG | 3 | 6,501 |
| `33e7d457` | Mapa ativo **Bar Bode Rouco**, A Obsessão, 1536 × 1024. O WebP é o destino atual do catálogo. | 625.516 | WebP | 2 | 1,251 |
| `178ce9ba` | Token **Caído/Morrendo** de Viktor, `token_state_v1.down_asset_id`. | 359.546 | PNG | 3 | 1,079 |
| `d75d0a94` | Token **Combate** de Viktor, galeria e `armed_asset_id`. | 351.273 | PNG | 3 | 1,054 |
| `2cfb2b9c` | Token **Base** de Viktor, galeria e `normal_asset_id`. | 242.675 | PNG | 3 | 0,728 |
| `b4d9594e` | Token **Combate** de **Wilian Fonseca Lira**, nas fichas pessoal e de campanha. Referenciado como imagem automática de token visível em Bar Bode Rouco. | 291.594 | PNG | 2 | 0,583 |
| `de687c26` | Token **Combate** de **Cauã Vilela**, na ficha pessoal. Referenciado como imagem automática de token visível em Bar Bode Rouco. | 288.963 | PNG | 2 | 0,578 |

Viktor aparece com o ID exato no retrato da ficha pessoal. A biblioteca pessoal usa o retrato selecionado e a rota de ficha, inclusive flutuante quando ela resolve o vínculo vivo, usa `CharacterPortrait`. Essas superfícies pedem `variant="portrait"` e caem no PNG para esse registro. A barra esquerda usa `tabletop_team_status.portrait_asset_id`, e o combate usa o retrato permitido do card, sobreposto pelos dados da equipe para jogadores vinculados. Nesses dois pontos o original é usado **se** o ID efetivo for `40b45825`. A leitura REST administrativa não tinha acesso à tabela de status. O CSV não identifica qual componente gerou os três GETs. Não houve correspondência direta dos sete objetos com mídias de Criações, pistas, capas ou retratos de NPC atribuídos nas fontes consultadas.

## 5. Diagnóstico do Storage

- Duas sondagens **HEAD** para o endpoint assinado, sem corpo, retornaram **200**, `Cache-Control: private, no-cache`, `cf-cache-status: DYNAMIC` e `accept-ranges: bytes`, com ETag presente, sem `Age` ou `Vary` observados. O `Content-Length` foi 2.166.995 B para `40b45825` e 625.516 B para `33e7d457`. HEAD e GET têm comportamentos distintos no CDN. Os HEAD DYNAMIC são compatíveis com o CSV de GET MISS e não medem uma taxa de HIT. `Accept-Ranges` indica suporte a intervalos, não ocorrência de downloads parciais.
- `uploadPrivateAsset` não passa `cacheControl` explicitamente. O `@supabase/storage-js` instalado usa `3600` como padrão. O adaptador de manutenção passa `cacheControl:'3600'`. O cabeçalho observado na rota assinada é a evidência relevante para os dois objetos atuais. Em HTTP, `private, no-cache` permite armazenamento pelo cache privado do navegador com revalidação antes de reutilização, e veda armazenamento por cache compartilhado conforme a semântica padrão. Isso permite 304 se o navegador enviar validadores e o servidor os aceitar para a mesma URL. URL nova cria outra chave HTTP e seu primeiro GET pode ser 200. `no-store` tem outra semântica. [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching)
- Basic CDN está disponível no Free. A documentação descreve maior eficiência para públicos e MISS para usuários distintos em privados sujeitos a autorização. CDN pode descartar objetos pouco acessados por região. Smart CDN, dos planos pagos elegíveis, sincroniza metadados e invalida em atualização/exclusão, com propagação de até 60 s. URLs assinadas são separadas por token mesmo no Smart CDN. O prazo de assinatura e o cache HTTP/CDN são independentes, e a CDN pode servir a mesma URL já em cache após expiração enquanto seu TTL durar. A assinatura funciona como um segredo portador de acesso durante sua validade. A aplicação deve reavaliar autorização para reutilizar bytes ou emitir nova assinatura. [Storage CDN](https://supabase.com/docs/guides/storage/cdn/fundamentals) · [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn) · [Assinatura Storage](https://supabase.com/docs/reference/javascript/storage-from-createsignedurl)
- O Free tem retenção de logs API/banco de um dia, 50 MB de limite máximo de upload do fornecedor, sem transformação de imagens, e 1 GB de Storage. O limite funcional do MESA para uploads de mídia vistos é 5 MiB. O plano Free oferece franquias fixas independentes de 5 GB para egress sem cache e cached egress e pode restringir as APIs da organização com 402 após aviso e período de carência. Não há garantia de janela aplicável na quinta. A restrição por egress é levantada no novo ciclo ou por upgrade elegível. [Preços](https://supabase.com/pricing) · [Excedente](https://supabase.com/kb/faqs/platform/exceed-egress-quota) · [Scaling](https://supabase.com/docs/guides/storage/production/scaling) · [Bandwidth](https://supabase.com/docs/guides/storage/serving/bandwidth)

## 6. Diagnóstico do cache

| Camada | Implementação atual |
| --- | --- |
| Metadados | `src/lib/private-image-cache.js`. TTL 60 s, 250 entradas compartilhadas por `asset:<id>` e `<coluna>:<id>:<slot>`, com cache negativo, renovação sob demanda e ordem por acesso. A mesma mídia consultada pelas duas formas pode ocupar duas chaves. Lotes por ID e deduplicação em `pendingMetadata` para chave de mesmo tipo. |
| URLs assinadas | Assinatura de 120 s e reutilização em memória por 105 s. Chave `asset.id:object_path:variant`, 120 entradas. Para imagens sem miniatura, variantes compactas acabam na mesma chave `full` que o original. Uma Promise em voo é compartilhada enquanto estiver na cache. Evicção em voo pode permitir outra assinatura. Sem limite global de assinaturas paralelas. |
| Variantes e snapshots | Miniaturas `data:image/webp;base64,…`. Falhas de transformação/dados registradas por 300 s, limite de inserção 120. O helper legado de snapshots prevê 60 s e dois modos. A biblioteca atual usa o cache TanStack, e só restou uma chamada de invalidação do helper legado ao entrar em campanha. Nenhuma dessas estruturas guarda bytes dos originais. |
| Componente | `src/components/PrivateImage.jsx` usa identidade com usuário, autorização da conta, asset, caminho e variante. O efeito também depende de `thumbnail_data` e visibilidade. Lazy usa `IntersectionObserver` com margem de 200 px, retendo visibilidade após entrar. Até uma renovação em erro do original por tentativa montada, além do fallback de miniatura quebrada. Preview recém-enviado usa Blob URL temporária revogada no cleanup e uma pré-carga separada da URL assinada. |
| Seletores e sessão | `src/components/usePrivateAssets.js` deduplica e ordena IDs para chave estável, mantém o último conjunto resolvido localmente. `AuthContext.jsx` altera escopo em logout/conta e `query-cache.js` limpa cache de mídia ao perder campanha. A limpeza dos Maps não é um sinal reativo para todos os elementos já montados. A renderização atual precisa ser retirada pelos fluxos de acesso e visibilidade da aplicação. |
| HTTP | Navegador pode manter bytes para uma URL. Chave assinada nova separa o cache HTTP da mesma imagem. O TTL de assinatura não revalida por si só um `<img>` que continua montado. A recuperação de erro invalida só a URL com falha e pode aproveitar uma renovação concorrente. |

| Evento | Efeito esperado no código para asset e acesso inalterados |
| --- | --- |
| 1. Expiração com imagem montada | Nenhum temporizador de renovação ou GET em `PrivateImage`. |
| 2. Solicitar assinatura nova | POST de assinatura. GET somente se a URL resultante for consumida. Outra instância pode continuar exibindo a URL antiga. |
| 3. Renderizar novamente | Objetos JS novos com os mesmos campos não mudam as dependências do efeito. Seleção muda prioridade do token, preserva `src`. |
| 4. Desmontar e remontar | URL quente reutilizável até 105 s. Com no-cache, navegador pode reutilizar em memória ou revalidar. Após TTL/evicção, nova assinatura e possível 200. |
| 5–7. PV, PE, SAN e condição | Sem dependência do mapa em atributos mecânicos. Roster e cards são atualizados. Se PV/SAN ou condição visual trocar o asset do token para caído, ou a aparência mudar, carregar a nova variante é legítimo. |
| 8–9. Abrir e fechar ficha flutuante | Abre nova árvore, consulta ficha/inventário conforme cache e pode montar o retrato. Fechar desmonta e não inicia mídia por si. Reabertura após TTL pode baixar mesmo com retrato ainda visível em outra superfície. |
| 10–11. Abrir e fechar painel de combate | Janela/ordem monta cards e passa IDs ao hook. Fechar a última janela esvazia o conjunto; hooks do combate continuam ativos no Tabletop. Reabrir com URL válida pode reaproveitar bytes conforme HTTP. Após TTL ou evicção, pode repetir os retratos. |
| 12–13. Revelar e ocultar status | Atualiza dados mecânicos. A projeção mantém a identidade permitida. Em jogadores, eventos visíveis agrupam leitura `read_encounter_cards_v21` por 35 ms, ocultos podem fazer patch direto. Sem troca do ID efetivo, nenhum novo GET de imagem é necessário. |
| 14. Compartilhar ou ocultar identidade | Mudança do conjunto de retratos autorizado. Revelar pode carregar imagem inédita, ocultar remove o ID do roster aplicável e o hook invalida o asset ausente no conjunto do combate do jogador. Nova revelação pode voltar a carregar. Preservar essa invalidação na correção. |
| 15–16. Mover ou rotacionar token | Lista usa chave `token.id`, com CSS para coordenada e rotação. A geometria não integra a chave do asset. Renderizar novo token ou alterar o visual são outros eventos. |
| 17–18. Trocar e voltar à cena | A troca limpa mapa/tokens e monta os da nova cena. Voltar antes do TTL pode usar a mesma URL. Voltar depois pode exigir novo corpo. Só o mundo selecionado exibe mapa. |
| 19–20. Foco e Realtime reconectado | Checagens explícitas da aplicação após cerca de 15 s de inatividade/foco e na reconexão. Revalidação REST de campanha/cena/equipe/combate e, quando pedida, leitura de metadados expirados. Mesmos IDs e mesmos campos preservam o `src` montado. Perda de acesso, mudança de cena ou identidade pode mudar montagem. |
| 21. Retornar a página | TTL/escopo continuam na aba enquanto o módulo permanece carregado. As árvores desmontadas podem voltar com URL nova. F5 e reabertura zeram o cache JS. |
| 22. Atingir capacidade | Assinaturas menos recentemente consultadas são descartadas, inclusive em voo se a capacidade for pressionada. A imagem montada continua exibida. Nova montagem da evictada repete assinatura e pode repetir corpo. |

`TabletopPage.jsx` lista capas de cena por ID em lotes de 60, mesmo antes de a lista ser aberta. Img da capa na lista depende de proximidade e o mapa fica restrito à cena montada. A lista de imagens disponíveis no seletor é consultada quando a aba de tokens do mestre está ativa. A identidade dos tokens escolhidos é derivada de IDs estáveis e da condição de caído. A string de IDs do mundo contém repetições, mas `assetsById` as deduplica na consulta. Mudanças de multiplicidade podem voltar a executar o efeito. Uma consulta de metadados não equivale a um GET do binário.

## 7. Diagnóstico das miniaturas

| Superfície e arquivos atuais | Mídia usada e medida recomendada |
| --- | --- |
| Biblioteca pessoal e campanhas, `src/pages/Dashboard.jsx` | Variantes `portrait`/`cover`, primeiros cards antecipados e restantes lazy. Priorizar miniatura e placeholder quando faltar. |
| Central do Mestre e cenas, `src/pages/CampaignPage.jsx`, `src/components/tabletop/SceneCards.jsx` | Capa de card usa variante compacta. Seis capas de cenas têm miniatura. Quatro capas antigas de campanha não têm. Miniatura ou placeholder nas listas. Em ampliação explícita, usar original autorizado. |
| Tabletop, `src/pages/TabletopPage.jsx`, `TabletopWorld.jsx`, `MyCharacterPanel.jsx` | A barra de equipe pede retrato compacto. `MyCharacterPanel` agrupa ações, `TabletopPage` exibe as imagens. Mapa pede `full`. Token em jogo pede variante de token, fallback para original. Lista e seletor podem usar miniatura/placeholder. No mundo, preservar alpha e avaliar nitidez no zoom antes de alterar a política. |
| Combate e iniciativas, `EncounterUI.jsx`, `EncounterInitiatives.jsx`, `TabletopEncounter.jsx` | Cards de equipe, inimigos e ordem usam `EncounterPortrait`, com miniatura local ou fallback integral. Preferir placeholder compacto quando faltar/for inválida e manter identidade autorizada pelo nome e ícone. |
| Ficha e ficha flutuante, `CharacterPortrait.jsx`, `CharacterSheet.jsx`, `TabletopSheetWindow.jsx` | Retrato da ficha usa `portrait` inclusive embutido. Pode compartilhar miniatura com cards. Reservar o original para ampliação ou edição quando a qualidade requerida justificar. A miniatura ausente de Viktor aciona o original também aqui. |
| `TokenPanel.jsx`, `FullNpcPanel.jsx`, `NarrativeNpcPanel.jsx`, `CreatureSheet.jsx` | Galeria pede `tokenCard`, editor/preview explícito pode pedir full. NPC completo usa surgimento lazy e IDs em lote. NPC narrativo pede variante em edição e listagem. V2.1 restaura algumas referências legadas de NPC e habilita a leitura autorizada. O fallback integral também se aplica a essa mídia quando não há miniatura. |
| Pistas, Criações e itens, `CampaignPage.jsx`, `CreationThumb.jsx`, `CreationImage.jsx`, `ContentImage.jsx` | Pista revelada e detalhe de Criação exibem original quando montados. Lista de Criações e imagem de modelo na ficha usam miniatura. Em `CreationThumb`, o componente posterga cada consulta pela proximidade, mas usa consulta individual de último asset por Criação distinta. |

Os perfis atuais de `src/lib/image-profiles.js` limitam o lado da miniatura a 240 px (retratos), 320 (tokens, pistas e outros), 460 (capas de campanha/cena) ou 200 (Criações), preservando proporção. Mapa não tem miniatura própria e pode ter capa separada. São tetos do perfil, não dimensões verificadas de cada original. No upload, WebP até 64 KiB, com assinatura binária RIFF/WEBP validada, e campo de até 90.000 caracteres no banco. Uma miniatura de 24.000 B vira 32.000 caracteres Base64. As 16 de um combate seriam 512 KB descomprimidos na mesma resposta e 3,072 MB em seis leituras independentes, antes de gzip/headers. O limite de 64 KiB produziria cerca de 1,398 MB de Base64 em 16 linhas; a compressão HTTP pode recuperar parte da expansão. São exemplos, não a distribuição medida do catálogo.

Os 74 objetos catalogados com miniatura observada (14 retratos, 54 tokens, seis capas de cena) têm máximo teórico de 6,66 MB de caracteres pelo limite do campo. `assetsById` sempre seleciona `thumbnail_data` mesmo para mapa/full. Quando o lote precisa apenas de identificação, separar projeção de miniatura ou excluir asset full do lote. Para miniaturas leves e poucos retornos, Base64 evita assinatura e download extras mas trafega novamente a cada leitura de metadados. Um objeto separado ganha cache por identidade e baixa sob demanda, ao custo de assinatura, operação e limpeza independentes. Gerar no dispositivo a partir de original já autorizado ajuda após a primeira visualização, mas se o original precisa ser baixado para fabricar thumb de card, o primeiro custo é o mesmo PNG integral. WebP full otimizado ajuda mapas e ampliação, sem substituir thumb semântica. Conservar Base64 para a manutenção urgente e medir bytes de PostgREST antes de ampliar seu uso.

## 8. Regressões recentes

A referência é `4c1412c` (consolidação das cinco fases) e `505e0ef` (RPC/admin). `git diff 505e0ef..cf447a6` não mostra alteração no cache central, em `PrivateImage.jsx` ou nos perfis. O problema antigo de fallback ganhou novas superfícies.

| Commit | Diferença com impacto observável |
| --- | --- |
| `66a8126` Combate V2 | Acrescentou painel, iniciativas, janela de ficha e assinatura Realtime de combate. Uma janela aberta monta imagens por participante e usa os dados de retrato do roster. O Tabletop lê combate mesmo com a janela fechada para sinalizar o encontro ativo. Esse acréscimo de leituras tem finalidade funcional. |
| `9130f4d` Combate V2.1 e NPCs | Reintroduz retratos/tokens de NPCs atribuídos quando elegíveis. `usePrivateAssets` passa a ser compartilhado entre ficha, NPC e combate. Move a seleção de retrato para consultas por IDs em lote. O ganho de cobertura visual pode aumentar GETs de originais legados sem thumb. Atualizações de status visível no jogador acrescentam um RPC de cards em lote, enquanto status oculto pode atualizar por patch. |
| `5607693` e `3223af3` | Compartilhamento individual muda o conjunto de IDs permitido. Layout responsivo pode mudar a proximidade/visibilidade de cartões. Nenhuma alteração no resolvedor de URL. Chaves de participantes são IDs. A abertura simultânea de acompanhamento e iniciativas amplia superfícies, mas o mesmo asset sem thumb converge para a mesma chave de assinatura, enquanto estiver válida. |
| `5f1797c` | Ícones são desenho SVG/JS no bundle, sem chamada ao bucket por arma. |
| `9a6d077` | Equipamentos acrescentam catálogo local, ação e dados de inventário. Pode haver REST/Edge do fluxo de alteração, sem evidência de invalidar cache de mapa ou de retrato. `ContentImage` existente pode montar ao abrir o conteúdo associado. |
| `ee63147`, `cf447a6` | A navegação por abas monta painéis conforme seção; o retrato fica na coluna de identidade. Cards de rituais usam dados/estilos locais. Rolagem usa `dice-roll` e alimenta store de histórico existente, sem download de retrato. |

O `TabletopPage` usa fluxos separados para equipe, cenas/campanha e tokens da cena, e o combate e o histórico têm assinaturas próprias. Fichas montadas acrescentam canais da ficha conforme a identidade. Cada efeito tem cleanup. O uso simultâneo de ficha e Tabletop pode observar a mesma entidade por finalidades distintas. Falta evidência de subscriptions vazando, de N+1 de assinaturas do mesmo asset com chave válida, de prefetch de binários de mapas inativos ou de novo mapa por dano comum. Foco/online podem acionar múltiplos fluxos REST mesmo sem mídia nova. O caso N+1 localizado é a listagem de Criações distintas quando visíveis, anterior ao combate. Confirmar volume antes de mexer nele.


## 9. Benchmark de sessão prolongada

O ensaio executou **quatro horas virtuais** em Edge/Chromium headless, com seis documentos independentes para um mestre e cinco jogadores, **16 cards de combate**, relógio `Date.now()` deslocado e backend em loopback. Usou os módulos reais `PrivateImage`, `usePrivateAssets`, `TabletopWorld`, `TabletopEncounter`/`useTabletopEncounter` e `CharacterPortrait`. A casca de navegação e os dados foram simulados, à maneira das fixtures do repositório. Cada doc tem conta e URL sintéticas independentes. As respostas de imagens usaram corpos válidos de teste de tamanho controlado, incluindo tamanhos exatos do mapa e retrato, ETag, `private, no-cache` e URL de assinatura com expiração. F5 recarrega a navegação e o reinício fecha e abre o mesmo perfil do navegador. O backend contou GETs, 200 com corpo, 304, assinaturas, REST, Edge e injeções Realtime. Bytes abaixo são **corpos HTTP de imagem efetivamente enviados pelo servidor local**, sem headers, assets estáticos Vite ou tamanho de pixels decodificados. A repetição conta pelo par cliente/asset após o primeiro corpo. Os RPCs foram simulados, sem payload representativo de produção.

| Evento, agregado para seis | Assinaturas | GET / 200 / 304 | Corpos repetidos | Bytes de imagem | REST / Edge / eventos RT |
| --- | ---: | ---: | ---: | ---: | ---: |
| Campanha fria | 6 | 6 / 6 / 0 | 0 | 1.992.720 | 6 / 0 / 0 |
| Tabletop frio | 30 | 30 / 30 / 0 | 0 | 20.509.680 | 24 / 0 / 0 |
| Primeira abertura de combate | 25 | 25 / 25 / 0 | 0 | 2.596.500 | 6 / 0 / 0 |
| Sondar a mesma URL quente 2× por papel | 0 | 12 / 0 / 12 | 0 | 0 | 0 / 0 / 0 |
| Abrir/fechar ficha quente | 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 / 0 |
| Reabrir painel antes do TTL | 6 | 6 / 6 / 0 | 0 | 576.000 | 6 / 0 / 0 |
| Ir a segunda cena pela primeira vez | 12 | 12 / 12 / 0 | 0 | 19.148.886 | 12 / 0 / 0 |
| Voltar antes do TTL | 0 | 6 / 0 / 6 | 0 | 0 | 12 / 0 / 0 |
| PV/PE/SAN e condição após TTL, com imagem montada | 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 / 6 |
| Mover/rotacionar token com mídia estável | 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 / 0 |
| Recuperar foco | 0 | 0 / 0 / 0 | 0 | 0 | 6 / 0 / 0 |
| Queda e retorno do canal + evento online | 0 | 0 / 0 / 0 | 0 | 0 | 6 / 0 / 12 |
| Reabrir ficha após TTL | 6 | 6 / 6 / 0 | 6 | **13.001.970** | 6 / 0 / 0 |
| Reabrir acompanhamento após TTL | 37 | 43 / 37 / 6 | 37 | 3.721.500 | 6 / 0 / 0 |
| Revelar e ocultar status (total dos dois) | 0 | 0 / 0 / 0 | 0 | 0 | 5 / 0 / 12 |
| Compartilhar identidade com cinco jogadores | 5 | 5 / 5 / 0 | 0 | 472.500 | 11 / 0 / 6 |
| Ocultar identidade | 0 | 0 / 0 / 0 | 0 | 0 | 6 / 0 / 6 |
| Compartilhar a mesma identidade de novo | 5 | 5 / 5 / 0 | 5 | 472.500 | 11 / 0 / 6 |
| Rolagens | 0 | 0 / 0 / 0 | 0 | 0 | 0 / 6 / 0 |
| Trocar asset do token para caído | 12 | 12 / 12 / 0 | 6 | 3.906.840 | 6 / 0 / 0 |
| Voltar às duas cenas após TTL (total) | 30 | 30 / 30 / 0 | 30 | 26.808.822 | 24 / 0 / 0 |
| Avançar para quatro horas, somente imagens montadas | 0 | 0 / 0 / 0 | 0 | 0 | 0 / 0 / 0 |
| Preparar painel antes do teste de capacidade | 48 | 48 / 48 / 0 | 48 | 17.195.970 | 6 / 0 / 0 |
| Evicção artificial (125 assinaturas por conta) | 750 | 0 / 0 / 0 | 0 | 0 | 0 / 0 / 0 |
| Reabrir painel quente após evicção | 48 | 48 / 48 / 0 | 48 | 17.195.970 | 0 / 0 / 0 |
| F5 e voltar ao Tabletop | 36 | 36 / 36 / 0 | 36 | 22.502.400 | 30 / 0 / 0 |
| Fechar navegador, reabrir perfil e Tabletop | 36 | 36 / 36 / 0 | 36 | 22.502.400 | 30 / 0 / 0 |

**Partida fria:** 25,10 MB de corpos locais somando campanha, mundo e a primeira abertura de combate. **Depois da partida:** outros 68,11 MB no roteiro com trocas, reconexão e aberturas até quatro horas, excluídos pressão artificial, preparação do teste de capacidade, F5 e reinício. Nenhum GET de mídia falhou ou retornou 206 nesse ensaio. Atos de fechar as janelas por si não geraram tráfego. Na reabertura quente, seis corpos corresponderam a um card cuja imagem ainda não havia sido carregada. O lazy layout muda quais imagens aparecem primeiro. Na reabertura tardia, cada cópia nova do retrato da ficha tinha 2.166.995 B, embora o mesmo retrato ainda estivesse disponível em outra superfície. Em contraste, as seis validações no retorno rápido à cena reutilizaram os bytes da URL antiga. A mudança para caído gerou seis corpos inéditos do novo token e seis corpos repetidos de outro token do conjunto após o TTL. O mapa permaneceu com zero corpos nesse evento. A regressão potencial de recarregar tokens companheiros em troca de conjunto precisa ser verificada no `TabletopPage` real antes de corrigir, pois aqui os loaders usaram a casca de teste.

**Alcance.** Foco/reconexão e visibilidade mediram a camada real de combate usando eventos injetados. A invocação de dados foi simulada, sem exercício de Auth, RLS e funções remotas. A ficha abriu o retrato real sem executar todo o editor, inventário ou navegação da ficha flutuante. Os testes locais existentes complementam esses pontos: `npm test` passou **350/350**. `node scripts/bench-image-requests.mjs` mediu seis assinaturas simuladas para seis cards legados e zero com miniatura. `node scripts/profile-tabletop-render.mjs` mediu 20 atualizações mecânicas em 40 tokens, mediana local de 0,003 ms do mundo memoizado contra 1,170 ms do isolado sem memoização. Essa última medida usa profiler React, não tráfego de rede.

### Como repetir o ensaio

Use Node 24 e Edge instalados, sem dependências adicionais. Salve os três blocos abaixo no mesmo diretório temporário, mantenha o diretório de trabalho na raiz do MESA e execute em PowerShell. Use `$env:MESA_BASELINE = '1'` para comparar com `cf447a6` ou `'0'` para medir o código atual da Fase A. Vite resolve os componentes reais, mas os módulos de Auth e Supabase são substituídos por mocks antes da importação. O servidor de teste escuta somente localhost e usa IDs e tickets fictícios. Resultados de carregamento lazy podem variar com viewport e navegador. Para homologação futura, portar o mesmo roteiro para `TabletopPage` completo com requisições restritas à instância local e registrar a origem de cada GET, resultados de permissões e bytes de WebSocket/REST.

~~~powershell
$env:MESA_AUDIT_THUMB = 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'
node (Join-Path $env:TEMP 'mesa-egress-run.mjs')
~~~

<details>
<summary>mesa-egress-test.jsx</summary>

~~~jsx
import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter} from 'react-router-dom'
import {QueryClientProvider} from '@tanstack/react-query'
import TabletopEncounter from '/src/components/encounters/TabletopEncounter.jsx'
import {TabletopWorld} from '/src/components/tabletop/TabletopWorld.jsx'
import CharacterPortrait from '/src/components/character/CharacterPortrait.jsx'
import PrivateImage from '/src/components/PrivateImage.jsx'
import {usePrivateAssets} from '/src/components/usePrivateAssets.js'
import {queryClient,setQueryIdentity} from '/src/lib/query-cache.js'
import * as media from '/src/lib/private-image-cache.js'
const {setPrivateImageScope,signedImage}=media
window.memoryStats=media.privateImageMemoryStats
import {supabase,role,u,id,fixture,step,join,setTime} from 'virtual:mesa-mock'
import '/src/pages/tabletop.css'
setPrivateImageScope(u);setQueryIdentity(u);
const world={current:null},handlers={current:{clearMapPreview(){},clearTokenPreview(){}}},noAction=()=>{};
const useAssets=(ids)=>usePrivateAssets(supabase,u,ids);
function Campaign(){
 const [state,set]=useState({scene:0,panel:false,sheet:false,fold:false,motion:0,down:false});
 const [slot,setSlot]=useState(null);
 const map=id(1+state.scene), tokenIds=state.scene===0?[state.down?id(10):id(3),id(4)]:[id(5)];
 const cover=useAssets([id(6)]); const mapAssets=useAssets(state.panel?[map]:[]); const teamAssets=useAssets(state.panel?[id(20),id(21),id(22)]:[]); const load=useAssets(state.panel?tokenIds:[]);
 const scene={id:'sc'+state.scene,name:'Cena '+state.scene,width:1536,height:1024,map_asset_id:map};
 useEffect(()=>{
  window.control=async (action,hour)=>{
   if(hour!==null)await setTime(hour);
   if(action==='campanha')set(s=>({...s,panel:false}));
   if(action==='table')set(s=>({...s,panel:true}));
   if(action==='sheet')set(s=>({...s,sheet:!s.sheet}));
   if(action==='scene')set(s=>({...s,scene:1-s.scene}));
   if(action==='move')set(s=>({...s,motion:s.motion+1}));
   if(action==='down')set(s=>({...s,down:!s.down}));
   if(action==='open')Array.from(document.querySelectorAll('button')).find(x=>x.textContent.includes('Abrir painel do combate'))?.click();
   if(action==='close')document.querySelector('.encounter-track-window [aria-label^="Fechar"]')?.click();
   if(action==='focus')window.dispatchEvent(new Event('focus'));
   if(action==='online'){join('CHANNEL_ERROR');join('SUBSCRIBED');window.dispatchEvent(new Event('online'));}
   if(action==='http304'){const img=document.querySelector('.tt-map');if(img){await fetch(img.src,{cache:'no-cache'}).then(r=>r.arrayBuffer());await fetch(img.src,{cache:'no-cache'}).then(r=>r.arrayBuffer());}}
   if(action==='roll')await supabase.functions.invoke('dice-roll',{body:{type:'manual'}});
   if(action==='fill')await Promise.all(Array.from({length:125},(_,i)=>signedImage(supabase,u,fixture(id(100+i)))));
   if(['vitals','show','hide','share','unshare'].includes(action))await step(action);
   return true;
  }
 },[]);
 return <>
  <PrivateImage asset={cover[id(6)]} variant="cover" alt="Capa de campanha"/>
  {state.panel&&<><aside style={{height:'45px'}}>{[20,21,22].map(n=><PrivateImage key={n} asset={teamAssets[id(n)]} {...(media.privateImageMemoryStats?{compact:true,mediaScope:'personal'}:{})} variant="portrait" width="32" height="32" alt="Equipe"/>)}</aside>
   <TabletopWorld key={scene.id} scene={scene} fit={.13} world={world} camera={{zoom:1,x:0,y:0}} mapAsset={mapAssets[map]}
   tokenItems={tokenIds.map((key,index)=>({token:{id:String(index),visual_state:'normal',display_name:'Token',name_visible:true},x:.25+state.motion*.001,y:.4,size:1,rotation:state.motion,asset:load[key],tokenBase:28}))} handlers={handlers}/>
   <div ref={setSlot}/><TabletopEncounter client={supabase} scope={u} campaignId="local" userId={u} master={role===0} slot={slot} team={[]} archived={false}/>
   {state.sheet&&<div style={{maxHeight:100}}><CharacterPortrait client={supabase} target={{character_id:u}} selectedId={id(20)} editable={false} change={noAction}/></div>}
  </>}
 </>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><QueryClientProvider client={queryClient}><Campaign/></QueryClientProvider></BrowserRouter>);
~~~

</details>

<details>
<summary>mesa-egress-mock.js</summary>

~~~javascript
export const role=Number(new URLSearchParams(location.search).get('r')),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),u=id(900+role);
export function fixture(assetId){return {id:assetId,object_path:assetId+'.png',mime_type:'image/png',thumbnail_data:null}}
const native=Date.now.bind(Date),channels=new Set();let clock=0,revision=1,shared=false,show=false,vitals=1;
Date.now=()=>native()+clock;
const req=async(path,body,method='POST')=>{const r=await fetch('/mock/'+role+'/'+path,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'}); return r.json()};
export async function setTime(v){clock=v*1000;await req('clock',{v})}
const participants=()=>Array.from({length:16},(_,n)=>({id:id(400+n),team_id:id(500+Number(n>=8)),kind:n<7&&n!==3?'player_character':'npc',campaign_character_id:id(600+n),visibility:n===3&&!shared?'master':'campaign',card_revision:revision,card:{name:'P'+n,portrait_asset_id:n===3&&!shared&&role?null:id(20+n),portrait_kind:'portrait',statuses_visible:n<7&&n!==3||role===0||show,pv_current:20-vitals,pe_current:18-vitals,san_current:30-vitals,pv_max:20,pe_max:18,san_max:30,conditions:vitals>1?[{id:'teste',label:'Teste'}]:[]}}));
const battle=()=>({signal_revision:revision,encounter:{id:id(800),title:'Combate de bancada',status:'active',revision,teams:[{id:id(500),name:'Aliados',color:'#444'},{id:id(501),name:'Outros',color:'#888'}],participants:participants()}});
const emitted=(table,newRow)=>{for(const c of channels)for(const [t,f] of c.handlers)if(t===table)f({new:newRow,eventType:'UPDATE'});void req('realtime',{table})};
export const emitReal=emitted;
export function join(status){for(const c of channels)c.callback?.(status);void req('realtime',{table:'join',status})}
export async function step(action){
 revision++;if(action==='vitals')vitals++;if(action==='show')show=true;if(action==='hide')show=false;if(action==='share')shared=true;if(action==='unshare')shared=false;
 if(action==='vitals'||action==='show'||action==='hide'){
 const p=participants()[7];const card=role?{...p.card,statuses_visible:show}:p.card;
 emitted(role?'encounter_player_cards':'encounter_live_cards',{campaign_id:'local',encounter_id:id(800),participant_id:p.id,card,revision});
 }else emitted('encounter_live_state',{campaign_id:'local',encounter_id:id(800),revision});
}
export const supabase={
 from(){const q={select:()=>q,in:(_key,ids)=>req('assets',{ids},'POST').then(data=>({data,error:null}))};return q},
 storage:{from:()=>({async createSignedUrl(path,ttl){const data=await req('sign',{path,ttl,clock});return{data,error:null}},async info(path){return{data:await req('info/'+path,undefined,'GET'),error:null}}})},
 rpc(name,parameters){
 const promise=req('rpc/'+name,parameters).then(()=>({data:name==='read_encounter_cards_v21'?participants().filter(p=>parameters.p_participants.includes(p.id)).map(p=>({encounter_id:id(800),participant_id:p.id,card:p.card,revision})):name==='read_encounter_v2'?battle():[],error:null}));
 promise.abortSignal=()=>promise;return promise},
 functions:{invoke:async(name,{body})=>({data:await req('edge/'+name,body),error:null})},
 channel(){const ch={handlers:[],on(type,opts,callback){this.handlers.push([opts.table,callback]);return this},subscribe(callback){this.callback=callback;queueMicrotask(()=>callback('SUBSCRIBED'));return this}};channels.add(ch);return ch},
 removeChannel(ch){channels.delete(ch);return Promise.resolve()}
};
~~~

</details>

<details>
<summary>mesa-egress-run.mjs</summary>

~~~javascript
import {pathToFileURL} from 'node:url';
import {execFileSync,spawn} from 'node:child_process';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const root=process.cwd();
const {createServer}=await import(pathToFileURL(join(root,'node_modules/vite/dist/node/index.js')).href);
const here=new URL('.',import.meta.url), fixture=await readFile(new URL('mesa-egress-test.jsx',here),'utf8'),mock=await readFile(new URL('mesa-egress-mock.js',here),'utf8');
const baseline=process.env.MESA_BASELINE==='1';
const changes=baseline?new Map(execFileSync('git',['diff','--name-only','--diff-filter=MR','cf447a6','--','src'],{encoding:'utf8'}).split(/\r?\n/).filter(f=>f.startsWith('src/')).map(f=>[f,execFileSync('git',['show','cf447a6:'+f],{encoding:'utf8'})])):new Map();
const portRoot='127.0.0.1', events=[], errors=[], clocks=new Map();let phase='startup',seq=0,browser,server,tab,origin;
const profile=await mkdtemp(join(tmpdir(),'mesa-egress-edge-'));
const sizes={1:625516,2:3102481,3:242675,4:291594,5:89000,6:332120,10:359546,20:2166995};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY2QAAAAASUVORK5CYII=','base64');
const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="teal"/></svg>');
const serial=new Map();
const wait=ms=>new Promise(r=>setTimeout(r,ms)), image=(path)=>Number(path.split('-').at(-1).split('.')[0]), assetId=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
function send(res,status,body,headers={}){if(!Buffer.isBuffer(body))body=Buffer.from(body);res.writeHead(status,{'Content-Length':body.length,...headers});res.end(body)}
function json(res,body,r,type,name){const bytes=JSON.stringify(body);events.push({phase,r,type,name,bytes:Buffer.byteLength(bytes)});send(res,200,bytes,{'Content-Type':'application/json','Cache-Control':'no-store'})}
async function middleware(req,res,next){
 const u=new URL(req.url,'http://localhost'); if(!u.pathname.startsWith('/mock/'))res.on('finish',()=>{if(res.statusCode>=400&&u.pathname!=='/favicon.ico')errors.push(u.pathname+' '+res.statusCode)});
 if(u.pathname==='/scenario')return send(res,200,'<!doctype html><meta charset="utf-8"><body style="margin:0;width:1360px">'+Array.from({length:6},(_,r)=>'<iframe style="position:absolute;inset:0" width="1360" height="850" src="/role?r='+r+'"></iframe>').join('')+'</body>',{'Content-Type':'text/html'});
 if(u.pathname==='/role'){const html=await server.transformIndexHtml(u.pathname,'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/__mesa-egress.jsx"></script>');return send(res,200,html,{'Content-Type':'text/html'});}
 if(!u.pathname.startsWith('/mock/'))return next();
 const [, ,r,kind,name]=u.pathname.split('/');const chunks=[];for await (const chunk of req)chunks.push(chunk);const p=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
 if(kind==='clock'){clocks.set(r,p.v);return send(res,200,'{}')}
 if(kind==='realtime'){events.push({phase,r,type:'rt',name:p.table,bytes:0});return send(res,200,'{}')}
 if(kind==='info'){const i=image(name);return json(res,{id:assetId(i),version:'v1',etag:'fixture-'+i,size:sizes[i]??(60000+i*1500),contentType:'image/png'},r,'info',i)}
 if(kind==='sign'){const token=String(++seq);serial.set(token,{r,t:clocks.get(r)||0,ttl:p.ttl,path:p.path});return json(res,{signedUrl:'/mock/'+r+'/img/'+p.path+'?sig='+token},r,kind,image(p.path));}
 if(kind==='assets'){const pngData='UklGRjQAAABXRUJQVlA4ICgAAADwAQCdASoBAAEAAQAcJaACdLoAA5gA/v89WAAAAA==';return json(res,p.ids.map(id=>({id,object_path:id+'.png',mime_type:'image/png',byte_size:sizes[image(id)]??100000,thumbnail_data:image(id)===22?validThumbnail:null})),r,'rest','media_assets');}
 if(kind==='rpc')return json(res,{},r,'rest',name);
 if(kind==='edge')return json(res,{id:++seq},r,'edge',name);
 if(kind==='img'){
  const i=image(name),tag='"fixture-'+i+'"',ticket=serial.get(u.searchParams.get('sig')),valid=ticket?.r===r&&ticket.path===name&&(clocks.get(r)||0)-ticket.t<=ticket.ttl;
  const status=!valid?403:req.headers['if-none-match']===tag?304:200;
  const size=sizes[i]??(60000+i*1500);
  const bytes=status===200?size:0;
  const body=Buffer.alloc(bytes,32);if(bytes)png.copy(body);
  events.push({phase,r,type:'img',name:i,bytes,status,conditional:!!req.headers['if-none-match']});
  return send(res,status,body,{'Content-Type':'image/png','Cache-Control':'private, no-cache','ETag':tag});
 }
 return send(res,404,'{}');
}
const validThumbnail=process.env.MESA_AUDIT_THUMB;
try{
 server=await createServer({root,logLevel:'error',envFile:false,server:{host:portRoot,port:0,hmr:false},plugins:[{
  name:'mesa-audit-fixture',enforce:'pre',
  resolveId(id){if(id==='virtual:mesa-mock')return '\0mesa:mock';if(id==='/__mesa-egress.jsx')return join(root,'__mesa-egress.jsx');if(/\/AuthContext(?:\.jsx)?$/.test(id))return '\0mesa:auth';if(/\/lib\/supabase(?:\.js)?$/.test(id))return '\0mesa:supabase'},
  load(id){const name=id.replaceAll('\\','/').slice(root.length+1);if(changes.has(name))return changes.get(name);if(id.endsWith('__mesa-egress.jsx'))return fixture;if(id==='\0mesa:mock')return mock;if(id==='\0mesa:auth')return "import {u,role} from 'virtual:mesa-mock'; export const useAuth=()=>({user:{id:u},account:{active:true,must_change_password:false,role:role?'jogador':'mestre'}});";if(id==='\0mesa:supabase')return "export {supabase} from 'virtual:mesa-mock';"},
  configureServer(s){s.middlewares.use((req,res,next)=>void middleware(req,res,next).catch(e=>{errors.push(String(e));res.end()}));}
 }]});
 await server.listen();origin='http://'+portRoot+':'+server.httpServer.address().port;
 async function connect(){
  browser=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless','--no-first-run','--disable-background-networking','--disable-default-apps','--disable-extensions','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-default-browser-check','--remote-debugging-port=0','--window-size=1500,1100','--user-data-dir='+profile,'about:blank'],{windowsHide:true});
  const port=await new Promise((r,j)=>{const timeout=setTimeout(()=>j(new Error('browser start')),12000);browser.stderr.on('data',b=>{const m=String(b).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timeout);r(m[1])}});browser.on('error',j)});
  const target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page');tab=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{tab.onopen=r;tab.onerror=j});let no=0;const pend=new Map();
  tab.onmessage=e=>{const m=JSON.parse(e.data);if(m.id)pend.get(m.id)?.(m);else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text)};
  const CDP=(method,params={})=>new Promise((r,j)=>{const id=++no;const timeout=setTimeout(()=>j(new Error(method)),12000);pend.set(id,m=>{clearTimeout(timeout);pend.delete(id);if(m.error)j(new Error(m.error.message));else r(m.result)});tab.send(JSON.stringify({id,method,params}))});
  await CDP('Runtime.enable');await CDP('Page.enable');
  const ev=async expression=>{const {result,exceptionDetails}=await CDP('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(exceptionDetails)throw new Error(exceptionDetails.exception?.description??exceptionDetails.text);return result.value};
  const ready=async()=>{for(let n=0;n<150;n++){if(await ev("[...document.querySelectorAll('iframe')].filter(f=>f.contentWindow.control).length===6").catch(()=>false)){await wait(2200);return}await wait(90)}console.log(await ev('JSON.stringify({loc:location.href,body:document.body?.innerHTML?.slice(0,150),inner:[...document.querySelectorAll("iframe")].slice(0,1).map(f=>[f.contentWindow.location.href,f.contentDocument.body?.innerHTML?.slice(0,500),f.contentWindow.performance.getEntriesByType("resource").map(e=>e.name).slice(-10)])})')); throw new Error('Fixture unavailable: '+errors.slice(-12))};
  return {CDP,ev,ready};
 }
 const close=async()=>{tab?.close();if(browser?.exitCode===null){const done=new Promise(r=>browser.once('exit',r));browser.kill();await Promise.race([done,wait(2000)])}await wait(200)};
 let conn=await connect();
 phase='camp-cold';await conn.CDP('Page.navigate',{url:origin+'/scenario'});await conn.ready();
 console.log('ready');
 const act=async(label,action,t=null)=>{phase=label;await conn.ev('Promise.all([...document.querySelectorAll("iframe")].map(f=>f.contentWindow.control('+JSON.stringify(action)+','+JSON.stringify(t)+')))');await wait(1800);for(let n=0;n<15;n++){const count=events.length;await wait(300);if(events.length===count)break}};
 await act('table-cold','table',0);
 await act('fight-cold','open',20);
 await act('http304','http304',25);
 const stage=await conn.ev("[...document.querySelectorAll('iframe')].map(f=>{const d=f.contentDocument;return {cards:d.querySelectorAll('.encounter-card').length,images:d.images.length,broken:[...d.images].filter(i=>i.complete&&!i.naturalWidth).length,close:[...d.querySelectorAll('.encounter-track-window button')].map(x=>x.getAttribute('aria-label')).find(x=>x?.startsWith('Fechar'))}})");
 console.log({stage});
 await act('sheet-warm','sheet',35);await act('sheet-close','sheet',40);
 await act('fight-close','close',45);await act('fight-warm','open',55);
 await act('scene-before','scene',65);await act('scene-return-before','scene',80);
 await act('vitals-after-expiry','vitals',1800);await act('move-rotate','move',1805);
 await act('focus','focus',1810);await act('reconnect','online',1820);
 await act('sheet-expired','sheet',1830);await act('sheet-close-2','sheet',1840);
 await act('fight-close-2','close',1850);await act('fight-expired','open',1860);
 await act('reveal-status','show',1870);await act('hide-status','hide',1880);
 await act('share-id','share',1890);await act('unshare-id','unshare',1900);await act('reshare-id','share',1910);
 await act('dice','roll',2000);await act('swap-token','down',3600);
 await act('scene-long','scene',7200);await act('scene-return-long','scene',7500);
 await act('idle-4h','idle',14400);
 await act('fight-close-3','close',14405);
 await act('fight-prime','open',14408);await act('fight-prime-close','close',14409);
 await act('lru-fill','fill',14410);await act('fight-lru','open',14415);
 const inSessionStats=await conn.ev(`[...document.querySelectorAll('iframe')].map(f=>f.contentWindow.memoryStats?.())`);
 phase='f5-camp';await conn.CDP('Page.reload');await conn.ready();
 await act('f5-table','table',14420);
 await close();
 phase='restart-camp';conn=await connect();await conn.CDP('Page.navigate',{url:origin+'/scenario'});await conn.ready();
 await act('restart-table','table',14425);
 const stats=await conn.ev(`[...document.querySelectorAll('iframe')].map(f=>f.contentWindow.memoryStats?.())`);
 const phases={};const seen=new Set();
 for(const e of events){
  const p=phases[e.phase]??={sign:0,info:0,rest:0,rt:0,edge:0,get:0,body:0,s304:0,fail:0,imageBytes:0,repeatBodies:0,mapBodies:0,portraitBodies:0,otherResponseBytes:0};
  if(e.type!=='img'){p[e.type]++;p.otherResponseBytes+=e.bytes;continue}p.get++;
  if(e.status===304)p.s304++;else if(e.status!==200)p.fail++;else{p.body++;p.imageBytes+=e.bytes;const k=e.r+':'+e.name;if(seen.has(k))p.repeatBodies++;seen.add(k);if(e.name<=2)p.mapBodies++;if(e.name===20)p.portraitBodies++;}
 }
 console.log(JSON.stringify({baseline,phases,stats,inSessionStats,errors:errors.slice(-8)},null,2));
 await close();
} finally {if(browser?.exitCode===null)browser.kill();if(server)await server.close();}
~~~

</details>

## 10. Inventário prioritário

Coleta em **01/12, 14h48 BRT** pelo mesmo `collectInventory` chamado por `scripts/maintain-images.mjs`. Foram **25 requisições, 525.009 B de respostas decodificadas e zero GET de originais** na coleta principal. Houve consultas pontuais adicionais de nomes, vínculos, roster e duas sondagens HEAD sem corpo. O volume do inventário é uma medida de bytes lidos pela ferramenta, sem equivalência direta com a cobrança do painel. Foram obtidos **139 objetos (75.359.377 B)**, dos quais **134 catalogados** e **5 sem registro no caminho físico**. A listagem física é instantânea e baseada em tamanho de objeto. O número de Storage Size no painel é outra métrica, com agregação e atraso próprios. Havia **60 PNGs (67.264.377 B, 89,3%)** e 13 candidatos a duplicação por ETag/tamanho, ainda sem prova de igualdade forte ou permissão de consolidação.

| Categoria de objetos | Total | Bytes somados | Com miniatura |
| --- | ---: | ---: | ---: |
| Mapas vinculados | 6 | 16.421.200 | 0, esperado |
| Retratos | 25 | 23.966.970 | 14 |
| Tokens | 89 | 14.106.426 | 54 |
| Capas de campanha | 4 | 1.069.828 | 0 |
| Capas de cena | 6 | 1.840.872 | 6 |
| Outras imagens sem vínculo direto identificado no inventário | 4 | 11.806.457 | 0 |
| Sem registro no caminho | 5 | 6.147.624 | — |

De 18 retratos pessoais, **dez continuam sem miniatura**, totalizando **20.309.105 B**. Nove têm referência direta de ficha no inventário. Para A Obsessão, seis vínculos de jogador incluem duas linhas Wilian que apontam para o mesmo retrato e uma linha sem retrato selecionado no cruzamento. Quatro retratos distintos resolvidos entre fichas vivas e legadas somam **9.049.930 B**, todos sem miniatura. Doze NPCs completos têm retratos/critérios de fallback catalogados somando 721.668 B por ocorrência de ficha, com miniaturas nas doze ocorrências. A criatura da campanha não tinha retrato resolvido por essa projeção e não foram listados NPCs narrativos nessa campanha. O conjunto de retratos de um encontro específico depende do roster, do estado efetivo e da visibilidade. Há 39.798.198 B catalogados com `campaign_id` direto de A Obsessão, incluindo capas antigas e imagens fora do roteiro. Retratos pessoais vinculados e tokens pessoais de cena podem estar fora desse subtotal.

| Ordem | ID e recurso | Tamanho/formato | Thumb | Frequência e próxima sessão | Método, ganho e risco |
| --- | --- | --- | --- | --- | --- |
| 1 | `40b45825` Viktor Drakven, retrato | 2.166.995 B PNG | Não | 3 GETs, líder da amostra, ficha vinculada | Thumb primeiro. Estimar até ~2,15 MB poupados por resposta de card se miniatura de 10–20 KB. Simular full WebP separadamente e comparar arte. Thumb isolada tem baixo risco. |
| 2 | `1ddb77f8` Wilian, `ca27867e` Mammon, `079ea5cb` Cauã, retratos | 2.210.876 / 2.437.213 / 2.234.846 B PNG | Não | Vínculos encontrados, sem GET no CSV | Thumb se estarão na mesa. Escolher até três só após Viktor. Full depois da comparação. Risco baixo para thumb. |
| 3 | `f26a8c06` Cemitério, `be10ff2a` Hospital de Santa Amália, `3c912e4b` Delegacia de Santa Amalia | 3.708.154 / 3.102.481 / 3.078.113 B PNG | — | Preparados em A Obsessão, sem GET no CSV. Ordem real depende do roteiro | Simular somente o próximo mapa confirmado. Preservar dimensões e bordas. Potencial de até vários MB por carga, sem previsão individual. Risco médio, com original retido. |
| 3 | `3a3b7258` A igreja, `2f6c573a` Hotel Serra Bela | 2.968.944 / 2.937.992 B PNG | — | Preparados em A Obsessão, sem GET no CSV | Mesmo procedimento, priorizado pelo roteiro. |
| 4 | `178ce9ba`, `d75d0a94`, `2cfb2b9c` tokens de Viktor | 359.546 / 351.273 / 242.675 B PNG | Não | 3 GETs cada, ficha/galeria | Gerar thumb onde necessário. Usar full otimizado apenas se alpha idêntico e nitidez aceita. Investigar A/B de galeria. |
| 4 | `b4d9594e` Wilian e `de687c26` Cauã, tokens Combate | 291.594 / 288.963 B PNG | Não | 2 GETs cada e vínculo de cena ativa | Priorizar antes de outros tokens se a mesa usar modo Combate. Reter PNG se alpha divergir ou ganho insuficiente. |
| Controle | `33e7d457` Bar Bode Rouco | 625.516 B WebP | — | 2 GETs, cena ativa | Validar reutilização e geometria. Há cópias locais privadas do original e destino. O PNG físico preservado tem 3.125.177 B. |
| Condicional | `a1671e4d` capa atual de A Obsessão | 332.120 B WebP | Não | Entrada na campanha, sem GET no CSV | Se a navegação aparecer na medição, thumb para card. Três capas anteriores (`2acd1d23`, `59c06192`, `a168b9c1`) somam 737.708 B e ficam históricas. |
| Depois | `461bea3b` Senhor Verissimo, `a3447f00` Helena, `226a3980` Ivan Kravinoff, `7c340284` Brenuz Lopes, `88821fa4` Icaro Mitev, `cad44c9a` retrato reutilizável de Cauã | 2.386.977 / 2.014.560 / 1.570.339 / 1.524.047 / 1.506.918 / 2.256.334 B PNG | Não | Sem GET no CSV e sem confirmação para quinta | Manutenção seletiva depois do roteiro. Validar escolha do retrato reutilizável antes de otimizar. |

As seis capas de cena (`213bae8d`, `867bc2e3`, `9fcf7e09`, `5a5868c3`, `29823ddf`, `fcec8ec6`) já são WebP com miniatura, 274.308–358.758 B no original. Conferir só em caso de fallback ou bytes REST elevados. `image-processing.js` protege alpha por comparação e mapas por cor/bordas, exige economia mínima e conserva original quando os critérios falham. Sem examinar os pixels de cada original, somente o teste local pode dizer quais PNGs precisam permanecer. A amostra anterior aprovou retrato de 2.231.599 B para 136.522 B e thumb de 8.638 B. O piloto do Bar Bode Rouco de 3.125.177 B para 625.516 B poupou 2.499.661 B por transferência, cerca de 80%. Esses resultados não são previsão garantida para outros arquivos. No diretório privado verificado há cópias do piloto. Para os demais IDs da lista, a existência de cópias autorizadas em outros locais deve ser conferida pelo proprietário pelo hash ou identidade do ativo. [Relatório anterior](RELATORIO_OTIMIZACAO_MESA.md)

## 11. Problemas comprovados

| Prioridade e evidência | Causa, responsável e impacto | Correção, dependências, risco e retorno |
| --- | --- | --- |
| **P0 · produção** | Storage domina o pico e o GET assinado entrega legados grandes. `40b45825` responde por 55,2% da amostra e sua miniatura está ausente. `PrivateImage.jsx`/`private-image-cache.js` solicitam full em ficha ou card quando recebem o asset sem thumb. | Thumb seletiva + política explícita de card. Complexidade baixa a média. Sem migração ou Edge para miniatura/política, sem configuração externa. Testar card, ficha, upload e autorização. Reverter patch ou thumb com a ferramenta. |
| **P1 · código e local** | A URL por caminho/assinatura é o cache do JS. Novas URLs em certas remontagens empurram o mesmo objeto para nova chave do navegador. `PrivateImage.jsx`, `TabletopPage.jsx`, `TabletopEncounter.jsx`, ficha flutuante. | Corrigir desperdícios por política de superfície e dedup no mesmo documento. Reuso binário estável na Fase C. Complexidade média/alta e risco de permissão; não estender validade em massa. Testar ≥120 s, F5, troca de conta, acesso perdido e bytes transmitidos. Cache C exige revisão de mídia e autorização, feature flag para retorno. |
| **P1 · código/histórico** | V2/V2.1 ampliaram o uso de originais legados em cards e remontagens. `EncounterPortrait` e cards de NPC são pontos de contenção. O layout muda quais cards entram no alcance do lazy. | Thumb/placeholder, conservar nome e gates. Baixa complexidade, risco visual moderado, sem SQL/Edge para o patch. Testar mestre, jogador, desktop/mobile, iniciativa e painel juntos, identidade oculta e status. Reverter via patch isolado. |
| **P1 · produção** | Cinco mapas preparados PNG somam 15.795.684 B. Cada visita fria autorizada é proporcional ao tamanho. | Simular o mapa provável e validar dimensões, grade, zoom e tokens. Sem SQL novo se a RPC atual estiver presente. Precisa cobertura de leitura antes de troca full, backup e aprovação. Risco visual médio. Reversão condicional usando original. |
| **P2 · código** | `assetsById` transporta Base64 mesmo em consulta full, metadados de capas inativas são preparados, listagem de Criações pode solicitar um último asset por card distinto. | Medir bytes REST, projeções por necessidade, batch por criação se dominar. Complexidade média, risco baixo/médio, sem Edge. Patches REST de projeção são reversíveis. Testar ordem e bounds, cold/warm e compatibilidade com rows legadas. |
| **P2 · código** | Cache de assinatura armazena Promises nas mesmas 120 entradas e não limita paralelismo. Churn sintético de IDs pode evictar pedido em voo. | Separar `pending` de cache e limitar concorrência após reprodução com perfis plausíveis. Sem SQL/Edge. Teste de mesmo ID concorrente, scope perdido e pressão. Risco baixo a médio. |
| **P3 · projeção** | Hoje quase todos os bytes de imagem de sessões frias saem do Supabase Storage; R2 elimina sua cobrança de egress direto para bytes migrados. | Piloto privado com provedor por localização e assinatura autorizada. Complexidade alta, SQL/Edge, conta/faturamento/CORS do proprietário. Aceitar só com matriz RLS e rollback efetivo; restaurar ponteiro Supabase. |

## 12. Hipóteses pendentes

- Participação baseada em janela completa por serviço no ciclo e origem exata do pico de 28/11. A retenção Free impede voltar indefinidamente. Painel de uso pode fornecer agregado, mas logs fornecidos não detalham o dia 28. Preservar agregados prospectivos por ambiente.
- Qual dos 18 GETs se repetiu dentro da mesma sessão e a taxa de recarga causada pelo Combate V2/V2.1 em produção. Falta correlação por usuário de teste e componente. A coleta de metadados e HEAD não revela isso.
- ID efetivo de retrato de Viktor da tabela da equipe e cards ativos em produção no instante dos acessos. Acesso administrativo REST a `tabletop_team_status`, `encounter_live_cards` e `encounter_player_cards` retornou acesso insuficiente quando consultado. O vínculo vivo e a referência selecionada estão confirmados. Validar a projeção com sessão autorizada de mestre/jogador, sem expor ficha ou chaves.
- Payload real de Base64 no pico de PostgREST, transformação de status em consultas repetidas por reconnect e eventual duplicação entre histórico/ficha. Medir projeção, compressão HTTP e cadência. Não há evidência de causa dominante.
- Possível efeito de caminho compartilhado por contexto de autorização, respostas parciais reais e diferenças de cache em Safari/Firefox. Medir em homologação privada com as regras reais. Nenhum token, query string assinada ou IP deve entrar no relatório.

## 13. Cache persistente no navegador

| Mecanismo | Benefício e limite no MESA |
| --- | --- |
| HTTP cache | Zero código para URL idêntica. Cabeçalho observado induz revalidação e a URL assinada muda. Reuso varia com navegador e modo de navegação. |
| Map/URLs em memória | Rápido, limpa por documento. URLs assinadas atuais são credenciais temporárias, e não identidade estável. Um pool pequeno de Blob URLs por versão resolve reutilização no próprio documento com política de acesso. |
| IndexedDB | Guarda Blob e metadados no mesmo registro/transaction, indexa por conta e último acesso. Controle explícito de capacidade, versão, expiração e purge. Escolha para piloto sem bibliotecas. |
| Cache API | Armazena par Request/Response com chave sintética possível. Não honra automaticamente cabeçalhos HTTP de expiração na política da aplicação. ACL, LRU, versão e purge requerem índice externo e limpeza. Evitar respostas opacas, chaves com token e caches globais indiscriminados. |
| Service Worker | Útil para interceptar fetch e política multiaba quando houver necessidade. Acrescenta controle de escopo, atualização, interceptação e risco de reutilizar respostas privadas fora do fluxo de autorização. Dispensável para piloto. |
| Blob URL e arquivos locais | Blob URL é ponte volátil para o DOM e retém o Blob enquanto viva. IndexedDB persiste bytes. OPFS adicionaria sincronização de arquivos e índice desnecessários neste volume. `localStorage` síncrono e textual fica fora do desenho. |

### Fluxo proposto

1. Frontend, autenticado, solicita IDs de mídia e contexto inequívoco de uso, como campanha/cena/participante ou ficha pessoal, em lote. Backend resolve identidade, associação, visibilidade e estado corrente. Reutilizar política RLS `media_assets` e condições contextuais de visibilidade (inclusive se outro contexto também permite o mesmo asset). “Pode ler o asset em outro lugar” não autoriza exibir sua identidade no combate oculto. IDs fora da autorização retornam ausência uniforme. Máximo inicial de 60 IDs/lote, com dedup em voo.
2. Resolver retorna `asset_id, revision, variant, MIME, tamanho, escopo efetivo` e autorização para o contexto. Cadastrar revisão monotônica para troca de bytes/path/MIME e outra ou revisão comum para alteração da miniatura. Mudança de visibilidade invalida o direito e a UI, mesmo quando a revisão binária não muda. Não guardar essa autorização em disco. Para o piloto, revalidar online antes da primeira renderização de cada montagem/contexto, consolidando pedidos contemporâneos na mesma autorização. Revalidar imagens montadas em alterações de ACL/contexto, foco e reconnect. Definir janela curta configurável para revalidar montadas e expirar sua apresentação se a confirmação faltar.
3. Chave de bytes em IndexedDB `[user_id, escopo_de_autorizacao, asset_id, revision, variant]`. Escopo por ficha pessoal ou campanha e contexto, e, para mídia secretável, por cena/participante quando aplicável. Usar resposta autorizada para chavear uma cópia já verificada. Nunca dedup entre contas. Preferir compartilhar ficha/card na mesma campanha quando autorização equivalente estiver confirmada no servidor. R2 e Supabase podem compartilhar chave apenas se a revisão representa comprovadamente os mesmos bytes. Em cache miss, pedir assinatura pelo ID no contexto, baixar diretamente por `fetch` CORS, verificando status, tipo, conteúdo e tamanho declarado. Descartar respostas de gerações antigas antes de renderizar ou gravar. Se download falhar após autorização, renovar assinatura uma vez e revalidar; em erro persistente, placeholder.
4. Na memória, compartilhar a Promise de download por chave e um pool de Blob URLs com referência por consumidor; revogar depois que o último elemento deixar de usar, ou imediatamente na retirada de acesso após remover `src`. Evitar Blob em React state de listas, carregar Blob do IndexedDB quando for exibir e cancelar downloads sem consumidores quando seguro. Estabelecer teto inicial de **40 MiB ou 250 objetos por conta**, **80 MiB por origem**, máximo por objeto igual ao limite funcional e LRU por bytes e último uso. Ajustar pelo `navigator.storage.estimate()`, manter transações pequenas e tentar uma evicção/regravação em `QuotaExceededError`. Falha de IndexedDB ou modo privado degrada para sessão em memória com o mesmo guard de autorização. Origem/partição pode perder todo o cache. Validar WebKit em dispositivo real e Chromium Android, sem promessa de armazenamento permanente.
5. Ao sair, trocar conta, bloquear sessão ou perder campanha, retirar imediatamente imagens e abortar pedidos daquele escopo, aumentar geração, revogar URLs e limpar os registros afetados. Emitir aviso multiaba transversal via `BroadcastChannel` e reconciliar no foco mesmo sem suporte do canal. Ocultação de token/identidade retira a apresentação correspondente e invalida escopo sensível, sem retirar a apresentação legítima de outro contexto independente. Exclusão de campanha limpa sua partição. Offline, sessão restaurada ou falha da autorização resultam em placeholder para privado, com estado somente para conteúdo público. Permitir uso online após nova autorização. Conteúdo secreto, pistas, identidades ocultáveis e materiais exclusivos do mestre ficam fora do cache persistente no piloto. Os bytes entregues anteriormente permanecem potencialmente recuperáveis por quem já os recebeu. Isolamento na aplicação e limpeza local limitam uso posterior pela UI.

**Decisão para quinta:** não promover a arquitetura persistente ampla. Ela precisa confirmar as projeções vivas, troca de contexto, cross-origin e mobile. Uma correção pequena de miniatura/card reduz diretamente a maior entrada comprovada. Para a fase C, começar por mapas visíveis e retratos pessoais autorizados de baixo risco. Combate secreto e pistas vêm somente após aceitar a matriz de revogação. [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) · [Cache API](https://developer.mozilla.org/en-US/docs/Web/API/Cache) · [Service Workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) · [Quotas e evicção](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [Blob URLs](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/blob) · [Liberação de Object URLs](https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static)

## 14. Cloudflare R2

**Recomendação condicional de piloto após quinta.** R2 Standard privado cabe com ampla margem técnica para o acervo atual e retira o egress direto dos binários migrados do Supabase. O Supabase mantém PostgreSQL, RLS, Auth, Realtime, catálogo, fichas, campanhas e funções. A Vercel mantém o frontend. O R2 requer conta e assinatura de faturamento com fluxo de checkout, controle de forma de pagamento e de utilização pela conta. É necessária aprovação do proprietário antes de ativar. Faixas Standard por mês: **10 GB-mês**, **1 milhão Classe A**, **10 milhões Classe B**, egress direto sem cobrança. Excedentes **US$ 0,015/GB-mês**, **US$ 4,50/milhão A**, **US$ 0,36/milhão B**, com arredondamento em unidades de cobrança documentadas. PUT, COPY e LIST são A, GET e HEAD são B. Serviços opcionais como Workers, imagens, logs e tráfego de outros provedores podem ter preço próprio. [Preços do R2](https://developers.cloudflare.com/r2/pricing/) · [Ativação](https://developers.cloudflare.com/r2/get-started/) · [Faturamento Cloudflare](https://developers.cloudflare.com/billing/understand/how-billing-works/)

### Compatibilidade e autorização

- `media_assets.id` é o identificador dos vínculos. Atualmente os objetos vivem em `mesa-images` e o caminho gerenciado deriva de uploader, ID e extensão pelo MIME. `replace_media_asset_file_v1` compara metadados, confere destino em `storage.objects` e preserva o ID. Fichas, Creations, cenas e galeria de tokens usam IDs. Filas, backup legado e manifestos de exclusão também podem guardar caminhos físicos. Por isso, mudar exclusivamente `object_path` ou `bucket_id` para R2 quebraria o funcionamento legado e a prova da ferramenta.
- Para o piloto, manter `media_assets` e a linha em Storage como fonte legada. Criar tabela privada de localizações de mídia com `asset_id`, `variant`, `revision`, `provider`, `object_key`, identidade de bucket, bytes, MIME, SHA-256 e estado `staged/active/retained`. Supabase é o padrão para assets sem localização aprovada. Uma localização R2 muda o provedor por ID via comparação de revisão, sem tocar nas referências ou apagar o objeto original. Restrição única de ativo por asset/variante e ações de serviço verificadas e idempotentes. No piloto não introduzir escritas R2 para usuário.
- A Edge Function valida credencial de usuário e conta habilitada e resolve autorização atual pelo ID e contexto usando cliente Supabase de usuário para RLS e projeções. A consulta privilegiada restrita para obter localização privada só ocorre depois dessa etapa. O backend valida o vínculo e a versão e seleciona o caminho de registro; o frontend envia IDs, sem caminho arbitrário. Para R2, assinar SigV4 no servidor com chave limitada ao bucket e à operação, validade recomendada curta, em torno de 60–120 s conforme latência e testes. Para Supabase, preservar assinatura sob RLS. Respostas de assinatura usam `no-store` com logs que excluem URLs e credenciais. Nunca entregar `service_role` ou credenciais da Cloudflare ao frontend. Download direto via URL temporária da região/endpoint S3. Sem proxy de bytes do Supabase ou da Vercel.
- A R2 permite presign para GET, PUT, HEAD e DELETE, expirando entre 1 s e 7 dias pelo protocolo suportado. A URL é reutilizável até expirar e funciona no endpoint S3 do R2, sem domínio customizado nessa modalidade. `r2.dev` permanece desligado. Configurar CORS para origem HTTPS exata de produção e de homologação aprovada, GET/HEAD no piloto, adicionar PUT e os cabeçalhos assinados quando uploads forem aprovados. Expor ETag e cabeçalhos de integridade só conforme necessidade de validação. CORS limita o que scripts do navegador podem ler, e a autorização fica na assinatura/backend. [Presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) · [CORS](https://developers.cloudflare.com/r2/buckets/cors/)

### Upload, substituição e exclusão

- Preservar `image-processing.js` e validação de bytes em `image-upload.js`. Backend cria reserva idempotente com caminho opaco inédito, usuário, vínculo, limite, MIME permitido, hash esperado e validade. Assinar PUT para chave exata e exigir cabeçalhos de tipo/checksum suportados. Content-Type assinado limita o cabeçalho, mas não prova que os bytes sejam imagem válida. Conferir tamanho real via HEAD, tipo, checksum e magic bytes por verificador de tamanho limitado antes de promover a mídia. Para validar integridade forte, usar checksum SHA-256 suportado pelo fluxo S3 ou verificação independente do objeto de staging. ETag não é hash SHA-256, principalmente com multipart. Considerar ultrapassagem de tamanho durante PUT no navegador, restrições por reserva, uma chave por tentativa, limite de concorrência e limpeza, sem usar o upload como confirmação da escrita no catálogo.
- O objeto em staging nunca fica assinável ao jogador. Confirmar por transação/CAS em revisão e autorização, tratando repetição, cancelamento e perda da resposta. Chaves físicas de produção são imutáveis. Durante validade do PUT, impedir escrita posterior em versão publicada, por staging e cópia validada para outra chave ou garantia equivalente verificada. Não promover um objeto quando ainda puder ser sobrescrito pela URL de upload. Abortados/órfãos entram em manifesto e limpeza idempotente só após TTL e verificação de referências. Estender adaptador e `replace_media_asset_file_v1` com operação separada para provedor externo, sem exigir catálogo `storage.objects` do R2.
- Antes de aceitar upload R2 em produção, estender `campaign-deletion`, `tabletop-scene-sync.js`, remoção de retrato/Criação, filas privadas, reservas e scripts de manutenção para identidades de provedor. O manifest deve copiar ou preservar objetos de fichas pessoais ao excluir campanha e validar hash antes de confirmar. Cobertura de referências precisa incluir vínculos vivos, cópias legadas, galerias, cards de combate, NPCs, cenas secretas, Criações, pistas, snapshots e fila. Exclusão não atua em um objeto compartilhado enquanto existir referência válida de outro escopo. Na fase piloto, pausar ou rejeitar ativação para um asset em operação de exclusão/substituição concorrente. Nunca transformar erro 403 em fallback automático para outro provedor. Reverter ponteiro somente após verificação dos mesmos direitos e objeto preservado.

### Piloto e migração

1. Proprietário aprova e configura bucket Standard privado de teste, faturamento, alertas, CORS e credenciais limitadas. Implementar adaptador/feature flag mantendo default Supabase.
2. Selecionar uma cópia local verificada do WebP Bar Bode Rouco ou outro mapa estável aprovado. Calcular SHA-256, comparar tamanho, MIME e confirmação independente de leitura do destino. Preservar ID, geometria, token e original no Supabase.
3. Ativar apenas o asset, de modo condicional à revisão e sem janela de exclusão. Testar mestre, jogador membro e conta sem permissão, e comprovar no navegador o host R2 com bytes, sem proxy Supabase. Conferir CORS, miniatura, expiração, autorização, latência e ausência de download duplicado.
4. Reverter ponteiro e conferir a versão Supabase em uma sessão. Reativar piloto após aceitação. Copiar outros assets em pequenos grupos, guardar manifestos com SHA-256 e backup privado. Somente discutir remoção dos originais depois de validação independente e aprovação.
5. Com cópia local validada do piloto, a origem usa **0 B de corpo** para copiar a imagem ao R2. Baixá-la uma vez do Supabase custaria 625.516 B de corpo. Copiar os 134 registros atuais com um GET por caminho catalogado custaria cerca de **69,21 MB** de corpos (75,36 MB físicos menos 6,15 MB sem registro), mais retries e metadados. O catálogo mais amplo segue sujeito a duplicatas e backlog, e não precisa migrar de uma vez.

**Janela de quinta:** o caminho de leitura piloto isolado é tecnicamente pequeno se já houver conta, bucket, credenciais e staging funcionais, além de autorizações e homologação prontas. Hoje isso não está estabelecido. A troca segura exige integração de autorização, resolver, feature flag, testes de papéis, CORS, erro/revogação e rollback. R2 de produção, uploads e ciclo de exclusão ficam para depois da sessão.

## 15. Alternativas de infraestrutura

| Opção | Impacto e latência | Segurança, disponibilidade e esforço | Rollback |
| --- | --- | --- | --- |
| Supabase Free com fallback e mídia otimizada | Reduz diretamente bytes de cada carga. Mesma latência/topologia e nenhuma dependência. | RLS e fluxo atuais. Exige manutenção focada, qualidade e monitoramento. Quota segue exposta a cargas frias. | Patch reversível, RPC e original retido. |
| Supabase Free + IndexedDB | Evita novas transferências após carga para mídia autorizada, incluindo F5 quando mantida. Primeira visita e descarte seguem pagando custo. | Implementação média, cotas e perda de cache mobile, depende das APIs do Supabase para autorização. | Feature flag, versionamento do banco local e purge. |
| Supabase Pro | Franquia maior e Smart CDN. Muda teto bem antes de alterar componentes. URLs distintas e payloads grandes ainda têm custo funcional. | Integração mínima, gasto recorrente e dependência única. Logs por sete dias e mais margem. | Retorno de plano mediante decisão do proprietário e verificação de recursos dependentes. |
| R2 Standard privado + Supabase | Remove egress de Storage para bytes migrados. Latência/TTFB Brasil precisa de medição em desktop/mobile. | Dependência adicional, faturamento, CORS, assinatura e compatibilidade de exclusão. Falha do R2 afeta assets migrados, autenticação continua no Supabase. | Ponteiro por asset e cópia retida. |
| Cloudflare Workers + R2 | Útil somente se houver caso demonstrado de autorização/envelope/cache além de presign. Pode acrescentar hop e quotas de Worker. | Outra superfície de autorização, custo, hosts e manutenção. Nenhuma vantagem necessária para o piloto S3 direto. | Desativar fluxo Worker se o adaptador e a política anterior existirem. |
| Backblaze B2/S3 compatível | B2 dá 10 GB iniciais de armazenamento, egress grátis até 3× do volume médio guardado e então US$ 0,01/GB com download direto. Pouco armazenamento gera franquia de rede pequena. | Integração similar com S3. Alternativas via parceiros exigem verificar topologia, cache, custo e direitos separadamente. | Preservar o mesmo contrato de adaptadores e os originais. [Preços do B2](https://www.backblaze.com/cloud-storage/pricing) |
| Assets públicos e estáticos Vercel | Mural, ícones e recursos publicáveis podem usar CDN da Vercel e bundle cacheável. | Hobby pessoal/não comercial com franquia de 100 GB de Fast Data Transfer. A URL publica o asset. Mapas, retratos protegidos, pistas e material fechado permanecem em armazenamento privado. | Reverter versão do frontend. [Planos Vercel](https://vercel.com/docs/plans) · [Hobby](https://vercel.com/docs/plans/hobby) |

Para seis usuários, escolher **Supabase Free otimizado com cache privado** enquanto sobra margem real. Preparar o desenho R2 incremental para evitar carregar orçamento de sessão no Supabase se a tendência observada ainda ultrapassar a franquia. Ambas as soluções preservam a redução de bytes e tempo no dispositivo. Um Worker não é necessário para isso. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

## 16. Comparação de custos

Valores em USD, conforme documentação consultada em 01/12/2026. Não incluem conversão cambial ou tributos. Os exemplos são cenários, sem compromisso de custo futuro.

| Arquitetura | Custo recorrente ilustrativo para o volume atual | Egress ou excedente |
| --- | --- | --- |
| Supabase Free | US$ 0 dentro das franquias da organização. IndexedDB e otimização não introduzem mensalidade. | 5 GB sem cache + 5 GB em cache. Aviso/carência e possibilidade de restrição após excedente. |
| Supabase Pro | A partir de US$ 25/mês, com primeiro projeto e créditos de compute conforme configuração. | 250 GB sem cache + 250 GB em cache. US$ 0,09/GB e US$ 0,03/GB respectivamente em excedente faturável. |
| R2 Standard | 0,075 GB-mês, por exemplo 2.000 writes/listas + 60.000 GETs/HEADs no mês, cabem nas três franquias. | Egress direto US$ 0. Requisições fora das franquias cobram por classe. Com 12 milhões de B/mês e demais itens dentro da franquia, ~US$ 0,72 só de B. |
| B2 direto | Se o volume médio ficar em 0,075 GB e houver 5 GB de egress no mês, 0,225 GB estaria na faixa de 3×. | ~US$ 0,05 pelo excedente de egress nesse exemplo, além de eventuais operações e serviços aplicáveis. R2 oferece margem de egress contratual mais simples. |
| Workers | Free documenta 100.000 requisições/dia com limites de CPU. Pago parte de US$ 5/mês conforme consumo. | Custos de Worker, armazenamento e serviços ligados permanecem independentes. Evitar no piloto. |

Com mapa já comprimido de 625.516 B, **1.000 novas cargas** ainda seriam 625,52 MB. Com Viktor integral, 1.000 seriam 2,167 GB. Exemplo de thumb de 15 KB binários (~20 KB Base64) reduziria aproximadamente 2,147 GB de corpo por 1.000 leituras frias de card com uma leitura de metadados de cada, antes de gzip e overhead. Uma mesma autorização local que reaproveita bytes sem GET evita a transferência do corpo completo mesmo com assinatura vencida. [Supabase egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress) · [Supabase preços](https://supabase.com/pricing) · [R2](https://developers.cloudflare.com/r2/pricing/) · [B2](https://www.backblaze.com/cloud-storage/pricing)


## 17. Plano emergencial para quinta-feira

### Orçamento a partir dos metadados

| Cenário | Por usuário frio | Para seis usuários | Base de cálculo |
| --- | ---: | ---: | --- |
| Entrada + cena Bar Bode Rouco | até **11,19 MB** no subconjunto identificado | **67,14 MB** | Capa 0,332 MB + mapa 0,626 MB + até 1,182 MB de imagens distintas de token referenciadas (inclui manual/automática) + quatro retratos distintos de 9,050 MB. Assume todos os retratos visíveis e um corpo por objeto. |
| Uma ida a outra cena preparada | **2,97–3,74 MB** | **17,81–22,46 MB** | São 2,94–3,71 MB de mapa + até 0,14 MB de tokens, calculados por cena. Cemitério, o maior par mapa/tokens, soma 3,743 MB. Capas sob demanda e retratos adicionais ficam fora deste item. |
| Seis cenas visitadas uma vez | **27,35 MB** | **164,13 MB** | 16,421 MB mapas + 1,552 MB referências de tokens somadas por cena + 9,050 MB retratos + 0,332 MB capa. A soma por cena pode contar token compartilhado novamente. Imagens fora do subconjunto e headers ficam fora. |
| Uma recarga fria adicional de Bar Bode Rouco | até **11,19 MB** | **67,14 MB** | F5 ou URLs novas de todos os objetos do subconjunto. Duas recargas extras custariam até 134,28 MB para o grupo. |
| Refazer apenas o mapa do Bar Bode Rouco | **0,626 MB** | **3,75 MB** | Uma transferência adicional do mapa já comprimido. O PNG anterior custaria 18,75 MB por rodada de seis clientes. |
| Quatro thumbs de jogadores no mesmo lote | ~0,08 MB de Base64, cenário | ~0,48 MB de Base64 | Hipótese de 15 KB binários cada, reuso de autorização e uma leitura por cliente. Frente a 54,30 MB dos originais em uma rodada, a diferença de payload seria ~53,82 MB, antes de gzip/releituras. |
| Otimizar um mapa preparado de 3,10 MB para 0,60 MB | ~2,50 MB de redução por carga | ~15 MB por carga do grupo | Cenário condicionado a aprovação de qualidade e dimensões. A taxa real depende de texturas, grade e transparência. |

Os 480 MB restantes não representam orçamento garantido. As estimativas cobrem mídia identificada. Combates com outros arquivos, ampliação, pistas, acervo de outros usuários, chamadas REST/Realtime, novas cargas e atividade até 06/12 podem somar. Uma implantação segura precisa de um teto operacional e leituras antes e depois. O budget sugerido é **20 MB para manutenção**, **40 MB para homologação**, **até 200 MB para sessão** e **150 MB reservados**. A margem nominal adicional é de cerca de 70 MB para atividade fora da sessão, atraso e arredondamento. Conferir saldo novamente no início de cada etapa. O gasto com manutenção deve incluir verificações em bytes reais.

### Sequência e pontos de parada

1. **Terça, após aprovação.** Proprietário confirma roteiro, até duas cenas de maior probabilidade e arquivos locais privados correspondentes. Rodar Fase A em localhost, medir uma biblioteca, um combate e uma ficha com e sem miniatura. Confirmar que o fallback de card continua mostrando nome e ícone. Separar o patch do resto.
2. **Antes da sessão.** Usar a ferramenta da Fase 05 para thumb do Viktor. Em seguida, avaliar as três thumbs de jogadores restantes e no máximo o mapa mais provável conforme orçamento. O script relê o original remoto em cada `apply` mesmo com cópia local, e releitura de destino no full. Viktor custa **2,17 MB de corpo** na conferência partindo de backup local, ou cerca de **4,33 MB** se também for preciso baixar para planejar. Os quatro retratos custariam **9,05 MB** de conferência, ou **18,10 MB** com aquisição + conferência. Um mapa preparado pode consumir outros 3–8 MB de origem e verificação. Priorizar arquivos locais e adiar itens que fariam ultrapassar 20 MB. Registrar separadamente os GETs de manutenção que usam endpoint autenticado.
3. **Quarta/quinta, com janela de rollback.** Homologar primeiro em localhost. Em produção autorizada, uma rodada controlada de mestre e jogador, uma abertura de combate, um retorno de cena e uma tentativa sem acesso. Conferir contador de imagem e atualização atrasada do painel. Budget de 40 MB. Se segurança, aparência, sync ou orçamento falhar, reverter o patch e ficar com as thumbs já aprovadas. Até a homologação, não planejar mudanças de infraestrutura.
4. **Quinta antes de jogar.** Conferir Usage, ausência de aviso/restrição e status do serviço. Comparar projeção da noite mais 150 MB de reserva com o saldo. Se o restante estiver abaixo de aproximadamente **250 MB**, escolher roteiro leve usando mapa ativo e até uma troca preparada e medir a entrada de um usuário antes de todos abrirem. Se o saldo ou 402 impedir a mesa, usar contingência. Durante o jogo centralizar troca de cena no mestre, evitar F5 de rotina e abertura em múltiplos aparelhos por pessoa. Monitorar por marcos de cena/intervalo, respeitando o atraso do painel, sem recarregar o Tabletop para inspecionar o uso.
5. **Contingência.** Se Auth/REST/Realtime deixarem de funcionar ou se a reserva precisar ser acionada, mestre usa mapas e fichas locais autorizados e controla a apresentação em chamada privada com participantes autorizados. Jogadores mantêm notas/rolagens locais, ou usam dados físicos e conferência pelo mestre. Não distribuir retratos, mapas ou pistas de áreas que o grupo não deva ver. Depois, reconciliar resultados uma vez com as fichas oficiais. Upgrade Pro é contingência opcional que depende de autorização para gasto. Ele não faz parte do plano principal e o ciclo reinicia em 06/12.

## 18. Plano definitivo de implementação

| Fase | Ordem e implementação | Dependências, testes e aceitação |
| --- | --- | --- |
| **A — Correções imediatas** | 1. Instrumentar local sem URLs/tokens em registro. 2. Em cards pequenos de combate/iniciativa, equipe, biblioteca e galeria, tornar fallback explícito e distinguir thumb ausente de rede falhando. Começar pelo combate e barra de equipe. Preservar fallback full em mapa e uso de alta resolução, sem alterar mecânicas nem status ocultos. 3. Reaproveitar a mesma chave autorizada do asset entre superfícies compatíveis. Aplicar dedup de Promises separado se pressão real justificar. Evitar alterar TTL indiscriminadamente. 4. Corrigir apenas pré-carregamento/projeções REST com bytes comprovados. | React atual, sem componente externo, SQL ou Edge para o primeiro patch. Cenário frio/quente, ≤105 s e >120 s, `PrivateImage` com thumb inválida, nós estáveis sob PV/PE/SAN/condições e título/identidade visíveis conforme ACL. Sem GET de full em compacto com thumb válida. Placeholder legível quando não houver variante no ponto de contenção escolhido. |
| **B — Otimização do acervo** | 1. `inventory` autorizado; selecionar ID explícito. 2. Usar `simulate --file` com cópia local, comparar SHA, qualidade e alpha. 3. Salvar plano/backup privado, executar cobertura de leitura quando exigida. 4. Aplicar thumb antes de full para o mesmo asset, monitorar e conferir com `status`. 5. Testar roteiro, corte e geometria. Se full aplicado primeiro, gerar plano novo para a thumb a partir do novo caminho ativo. | Node e Chromium existentes, `scripts/maintain-images.mjs` obrigatório, RPC atual e permissões admin já usadas no piloto. SQL condicional de cobertura/reversão existente; Edge dispensável. Thumb e destino confirmados, origem preservada, variantes acessíveis só no escopo, regressão visual zero conforme critérios. |
| **C — Cache persistente** | 1. Introduzir revisão de mídia/variante e autorização batelada por contexto. 2. Implementar IndexedDB e pool de Blob URLs com abort, LRU e purge. 3. Ativar via flag para mapas visíveis e retratos pessoais online, depois expandir conforme testes. 4. Instrumentar `ready/denied/cache-hit/miss/evict/retry` sem segredos. | SQL incremental e testes de RLS. RPC de leitura com projeção enxuta pode servir para Supabase, sem Edge nesta fase se a autorização e resolução forem obtidas sob RLS. Validar transição/revisão e CORS de fetch. Desktop, iOS Safari e Android, F5, logout, troca de usuário, ACL, offline, quota, tab concorrente. Desligar flag e purgar banco para rollback. |
| **D — R2, se margem insuficiente** | 1. Configuração privada e adaptador duplo. 2. Resolver/cópia/ativação de um asset sem alterar uploads. 3. Matriz de autorização, download direto, CORS, rollback e métricas. 4. Grupos pequenos com original retido. 5. Uploads/exclusão/manutenção completos em etapa separada. | Conta e billing aprovados, credenciais de escopo mínimo, tabela privada de localizações e Edge de assinatura. Testar cópia por checksum, mudança concorrente, exclusão, isolamento por campanha, upload parcial, tentativas repetidas e rollback. Se C estiver estável, o mesmo resolvedor/cache pode trocar provedor sem alterar componentes. |

**Gatilho para D:** depois de A/B, medir pelo menos duas sessões representativas e observar a curva do ciclo novo. Se a projeção conservadora ainda se aproximar de **4 GB de egress sem cache por ciclo** ou o maior dia continuar a comprometer a margem, priorizar piloto privado. Esse valor é uma margem operacional (80% da franquia), não uma nova franquia. Com a margem recuperada e a fase C entregue, adiar a troca de provedor é uma opção sustentável. Revisar diagnóstico se PostgREST/Realtime passarem a dominar.

### Procedimento reproduzível da Fase B, após aprovação

Execute localmente a partir da raiz. A seleção usa ID completo e o diretório privado fica fora do Git. Se a cópia de Viktor não existir, o proprietário decide se autoriza um download individual contabilizado no limite da seção 17.

~~~powershell
$work = Join-Path $env:LOCALAPPDATA 'MESA\maintenance\egress-v2'
$current = node --env-file=.env.admin.local scripts/maintain-images.mjs inventory --work-dir $work | ConvertFrom-Json
$selectedId = '40b45825-07ad-4675-9a1e-c45764e61b0b'
$simulation = node scripts/maintain-images.mjs simulate --inventory $current.file --work-dir $work --id $selectedId --file $copiaAutorizada | ConvertFrom-Json
$choice = $simulation.results[0]
$planned = Get-Content -Raw -LiteralPath $choice.plan | ConvertFrom-Json
$approved = @('--plan', $choice.plan, '--confirm', $selectedId, '--approve', $choice.approve, '--allow-hosted', $planned.origin)

# Depois da revisão da miniatura, do backup e da aprovação da execução.
node --env-file=.env.admin.local scripts/maintain-images.mjs apply @approved --change thumbnail
node --env-file=.env.admin.local scripts/maintain-images.mjs status --plan $choice.plan

# Para um plano full aprovado, exportar a consulta de cobertura e guardar sua resposta.
node scripts/maintain-images.mjs coverage-sql --plan $choice.plan
# Só com a evidência recente e o original preservado.
node --env-file=.env.admin.local scripts/maintain-images.mjs apply @approved --change full --evidence $evidence
~~~

Toda simulação envolve conferir o candidato no tamanho real e no zoom previsto. Para substituição full, usar a consulta de cobertura do plano e salvar apenas o JSON em arquivo privado para `$evidence`. Em falha parcial, verificar `status` e `journal.jsonl` antes de repetir o mesmo plano. Reverter full por `rollback --change full` com cobertura atualizada. Para thumb, usar o SQL condicional emitido por `thumbnail-rollback-sql` no mesmo plano/path e validar o ID retornado. A Fase 05 documenta os limites da ferramenta e o backup. [Relatório da Fase 05](RELATORIO_OTIMIZACAO_MESA.md#16-fase-05--acervo-existente-e-conclusão)

## 19. Arquivos afetados

| Fase | Arquivos ou pontos de entrada |
| --- | --- |
| A | `src/lib/private-image-cache.js`, `src/components/PrivateImage.jsx`, `src/components/usePrivateAssets.js`, `src/components/encounters/EncounterUI.jsx`, `EncounterInitiatives.jsx`, `TabletopEncounter.jsx`, `useTabletopEncounter.js`, `src/pages/TabletopPage.jsx`. Aplicar gradualmente nos usos de `Dashboard.jsx`, `CampaignPage.jsx`, `SceneCards.jsx`, `FullNpcPanel.jsx`, `TokenPanel.jsx`, `CharacterPortrait.jsx` e `CreationThumb.jsx` conforme medição. `TabletopWorld.jsx` mantém mapa full e chaves estáveis. |
| B | Operar `scripts/maintain-images.mjs`, `scripts/lib/media-inventory.mjs`, `media-admin.mjs`, `media-operation.mjs`, perfis/processamento e RPC existente. Arquivos do plano, originais e hashes ficam fora do Git. |
| C | Novo módulo `src/lib/private-image-store.js`, ajustes em `private-image-cache.js`, `PrivateImage.jsx`, `usePrivateAssets.js`, `AuthContext.jsx`, `query-cache.js`, passagem de contexto no Tabletop/combate e fichas. Novo SQL de revisão/contexto após testes PGlite e homologação das políticas reais. |
| D | Novo adaptador `src/lib/private-media-delivery.js` ou extensão do resolvedor C, SQL da localização, `supabase/functions/media-authorize/index.ts` e `supabase/config.toml`. Para escrita, `image-upload.js`, `portrait-storage.js`, `creation-images.js`, `tabletop-scene-sync.js`, upload/remoção em `TabletopPage.jsx`/`CampaignPage.jsx`, `campaign-deletion`, scripts, filas e migrações associadas. |

## 20. Migrações e configurações necessárias

- **A/B:** aplicação de miniatura usa coluna `thumbnail_data` de `20261201120000_private_image_thumbnails.sql`. Full usa `20261206120000_media_maintenance_rpc.sql` já utilizada no piloto. Validar versão disponível antes da manutenção. Não modificar a política de Storage ou grants para ganhar cache. Para arquivos com referências literais no backup/fila, suspender substituição até prova e cobertura compatível.
- **C:** migração incremental com `media_assets.media_revision bigint not null default 1`, trigger para mudar revisão só com mudança de bytes/caminho/variante (`IS DISTINCT FROM`) e APIs que escrevem novas gerações em caminhos imutáveis. Revisão deve acompanhar substituição/restauro mesmo com o mesmo ID. Expor somente projeção autorizada por ID/contexto, via visão invoker ou RPC revisada com `search_path` fixo se for necessária função privilegiada. Validar o contexto mesmo quando a RLS genérica permite a mídia. Revogar execução para `anon`, tolerar registros legados e testar `authenticated` por papel. Isso é especificação de migração, não SQL aplicado.
- **D:** tabela privada de localizações/versionamento, unicidade de ativo por ID/variante e estado versionado, RPC de ativação só para serviço com CAS, e jobs/manifestos provider-aware antes do upload. A função `media-authorize` verifica Auth/RLS e assina URL no modo leitura. Ampliar para reserva/finalização em revisão separada. Manter segredo SigV4 exclusivamente na infraestrutura de backend, e tokens com operações/buckets mínimos. O proprietário aprova cobrança, origens CORS, segredo, alertas e ambiente para testar. A Vercel continua com chaves públicas de cliente apenas.
- **Operacional:** proprietário confirma isenção de outros projetos pelo painel, roteiro, cópias locais e momento de publicação. Acompanha Usage no Supabase, valida a janela de homologação e solicita explicitamente os passos posteriores. Após piloto R2, manter contador de solicitações Classe A/B, falhas por provedor e volume de egress apenas do backend. Alertas de faturamento ajudam a monitorar, e um limite rígido depende da capacidade efetivamente configurada.

## 21. Segurança e rollback

- **Autorização:** preservar tabela de mídia sob RLS, Storage e R2 privados, permissões por conta/campanha, vínculo, identidade e visibilidade. A ausência de status é independente de poder ver o retrato. Remoção de status não apaga imagem que continua autorizada. Ocultação da identidade invalida sua exibição e precisa ser reconciliada em reconnect. Uma URL já emitida e bytes já recebidos podem continuar acessíveis dentro do limite do provedor/cliente. Evitar dar nova URL e retirar a UI assim que revogar.
- **Autorização em produção:** smoke test de mestre, jogador da campanha e sessão autorizada sem acesso àquela mídia. Verificar que consulta/sign para asset não autorizado retorna nenhum objeto, que a chave cacheada não atravessa sessão e que status e retrato seguem as mesmas regras antes e depois. No benchmark e na instrumentação real, usar somente prefixo/ID de teste e contagens, sem assinatura, informação pessoal ou logs crus.
- **Rollback por fase:** A reverte patch pequeno e independente. B condicionalmente retoma referência anterior e conserva ambos os binários e metadados. C desliga flag e encerra leases/áreas, revoga Object URLs e limpa o IndexedDB afetado. D reverte apontador para localização Supabase preservada e refaz autorização pelo mesmo ID. Registrar revisão corrente, plano e checksums em local restrito. A troca não deve apagar originais ou concentrar todo o acervo em um lote.
- **Concorrência:** validar mudança de geração após cada await sensível. A tela não deve ressuscitar imagem antiga em pausa/reconexão, reordenação rápida, logout ou troca de conta. Limpeza de fila respeita referências existentes, evita tentativa quando a mídia estiver em escrita ou backup e confirma remoção só no provedor certo.

## 22. Critérios de aceitação

| Meta | Como aprovar |
| --- | --- |
| Zero download redundante na mesma sessão para imagem inalterada e autorizada, salvo descarte | Conta por ID/revisão/variante/contexto, em navegador com cache normal, várias remontagens pós-TTL e pressão limite. Aceitar 304 (sem corpo) e download novo somente por motivo registrado. Cache atual não consegue garantir essa meta. |
| Zero GET de mapa por PV/PE/SAN/condição sem mudança de mapa | Rodar no Tabletop com mapa montado e estados que mudam o token para caído e voltam. Comparar mapa pelo ID e corpos HTTP. |
| Zero corpo de retrato já disponível ao abrir painel ou ficha | Testar origem fria, quente, após TTL, F5 e fechar/reabrir navegador. Para cache C, confirmar autorização recente e revisar evicção e erro. |
| Miniaturas em cards e preservação da aparência | PNG legado com e sem thumb, WebP, thumb indisponível, card de 48 px, tela móvel. Inspecionar resolução/dimensões, contraste de grade, alpha de token por comparação de pixels, centralização e fidelidade visual. |
| Segurança e sincronização | Mestre/jogador/sem acesso, alteração de vínculo, convite, personagem vinculado e legado, status e identidade ocultos, exclusão e órfãos. Testar RLS PostgreSQL e Storage, WebKit/Chromium desktop/mobile, duas abas, offline, cache cheio, alteração concorrente, eventos fora de ordem, refresh e rejoin. A UI deve retirar imagem assim que perde autorização conhecida. |
| Sustentabilidade | Guardar egress sem cache e cacheado do ciclo, painel antes/depois, uso de Storage, bytes/cliente por cena, GET/304 e payload REST/Realtime. Aderência ao Free depende de ciclos observados e manutenção. Meta não validada com o ciclo atual. |

## 23. Fontes consultadas

Consulta em 01/12/2026. As leituras do projeto são do painel Usage, CSV fornecido, inventário administrativo e duas sondagens HEAD. Arquivos locais são citados ao longo do relatório. A comparação de histórico usa `4c1412c`, `505e0ef` e os commits posteriores até `cf447a6`.

- Supabase, contabilização, egress de Storage e preço. [Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress) · [Bandwidth](https://supabase.com/docs/guides/storage/serving/bandwidth) · [Pricing](https://supabase.com/pricing) · [Excedente](https://supabase.com/kb/faqs/platform/exceed-egress-quota)
- Supabase, CDN, validade e produção. [Fundamentos](https://supabase.com/docs/guides/storage/cdn/fundamentals) · [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn) · [Métricas](https://supabase.com/docs/guides/storage/cdn/metrics) · [Scaling](https://supabase.com/docs/guides/storage/production/scaling) · [createSignedUrl](https://supabase.com/docs/reference/javascript/storage-from-createsignedurl)
- Cloudflare, operação privada e preços. [R2 Standard](https://developers.cloudflare.com/r2/pricing/) · [Início e assinatura](https://developers.cloudflare.com/r2/get-started/) · [Faturamento](https://developers.cloudflare.com/billing/understand/how-billing-works/) · [Presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) · [CORS](https://developers.cloudflare.com/r2/buckets/cors/) · [Workers](https://developers.cloudflare.com/workers/platform/pricing/)
- APIs de navegador. [HTTP Caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching) · [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) · [Cache](https://developer.mozilla.org/en-US/docs/Web/API/Cache) · [Service Worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) · [Quotas e eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [Blob URLs](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/blob) · [revokeObjectURL](https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static)
- Alternativas de infraestrutura. [Backblaze B2](https://www.backblaze.com/cloud-storage/pricing) · [Vercel planos](https://vercel.com/docs/plans) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel limites](https://vercel.com/docs/limits)

## 24. Limitações

- Os logs fornecidos abrangem uma janela de 24 horas e estão agregados. O período completo, horários, intervalos, duplicatas dentro de sessão e distribuição de headers de GET fora do CSV não foram reconstituídos. Os HEAD sem corpo verificaram dois assets e são pontuais. A diferença entre leitura da ferramenta e medição faturada foi preservada em todo o relatório.
- O inventário percorreu tabelas autorizadas e não leu bytes de imagens. Referências em `tabletop_team_status`, cards de combate, backups legados e fila privada ficaram parcial ou totalmente fora das sondagens REST administrativas. A origem dos downloads por superfície e associação de identidade no momento dos GETs continuam inferências. Relevância de mapas preparados depende do roteiro do mestre.
- O benchmark usa componentes reais e backend local, com seis documentos e dados sintéticos. Ele explica mecanismos, não reproduz latência, CDN, fila de Realtime, tamanho real de mensagens ou taxa de tráfego de uma sessão em produção. Não houve aferição iOS/Android real nem amostra pós-correção. Os cenários de economia e custo estão identificados como projeções.
- A entrega desta etapa consiste na auditoria, inventário e plano. As alterações de código, produção, serviços e condições de faturamento permanecem como ações das fases propostas.

**Ordem para iniciar após aprovação:** conter o fallback de cards e medir → gerar thumb para Viktor e candidatos do roteiro com a ferramenta existente → homologar quinta com reserva → implementar cache privado versionado → ativar piloto R2 somente conforme margem e validação.



## Fase A — Implementação e validação em 01/12/2026

### Decisões aplicadas

- Cards de combate e iniciativa, equipe, bibliotecas, NPCs, seletores, galerias, capas e cards de Criações pedem miniatura. Se faltar ou falhar, podem reaproveitar um Blob integral **já disponível** no mesmo contexto e novamente autorizado. Caso contrário, exibem o placeholder e preservam o texto e as ações. O binário integral é buscado nas superfícies de detalhe: mapa ativo, token efetivamente renderizado, ficha em que o retrato precisa de mais resolução, prévia explícita da galeria, pista e edição. O mundo continua aceitando a miniatura de token já prevista pelo perfil, com original disponível quando não há miniatura.
- A foto da ficha normal e flutuante reaproveita a miniatura do retrato quando o quadro tem até 180 × 240 px CSS. `ResizeObserver` detecta quadros maiores e solicita o original. Em ausência ou falha de miniatura, a ficha continua exibindo o original autorizado. A referência do perfil é um retrato WebP de até 240 px no maior lado. A ficha flutuante da reprodução usou um quadro de aproximadamente 122 px de altura em desktop.
- O pool guarda `Blob` e Object URL por usuário, contexto, ID, caminho, variante e versão confirmada. As operações em andamento ficam fora do LRU de assinaturas. Antes da cessão de um Blob, o pool consulta `storage.info` com o cliente autenticado, em paralelo limitado a quatro operações. O resultado novo é confrontado com versão e ID do objeto. No primeiro download, confronta também tamanho, MIME e ETag forte ou, se for preciso, confirma a versão com outra leitura de metadados. A assinatura padrão mantém 120 s de validade e 105 s de reutilização, com chave que considera o contexto e a versão conhecida. A publicação da resposta exige que a operação e o usuário continuem válidos. CORS indisponível, falta de versão utilizável, capacidade sem descarte seguro ou suporte insuficiente a Blob URL usam a imagem tradicional autorizada. Recusa de acesso do Storage interrompe o fluxo.
- Limite de **40 MiB e 120 objetos**, com **24 MiB e 80 objetos** quando o navegador informa até 4 GB de memória. O pool reserva espaço antes do fetch, descarta primeiro entradas sem consumidores e expira entradas soltas após quatro horas de inatividade. URLs de objetos usados permanecem presas aos consumidores. Logout, troca de conta, perda de campanha, retirada de token/identidade e mudança de versão conhecida cancelam operações ou invalidam os consumidores afetados. Ao sair de uma cena como jogador, os bytes podem ficar sem Object URL até nova confirmação de acesso. Campanha, cena, combate, NPC e pista usam escopos distintos quando a permissão de exibir difere. O evento que altera só status mantém o retrato permitido. A proteção de quem já recebeu bytes continua limitada pelo navegador e pela validade de uma URL já entregue.
- No Tabletop, a troca do conjunto de imagens de token mantém os metadados dos IDs ainda presentes na mesma cena e consulta só IDs novos ou sem dados. Mudanças de acesso removem o contexto. O mapa ativo e a pista pedem projeção sem Base64. Um cache rico pode atender uma leitura integral. Capas de cenas preparadas são lidas ao abrir a lista do mestre, enquanto a capa ativa continua disponível fora dela. Essas mudanças preservam o patch incremental e a consulta de autorização existente.
- A entrada do Storage de Viktor confirmou em leitura só de metadados a presença de ID, versão e ETag, MIME PNG e tamanho 2.166.995 B. Foram 2 chamadas, 651 B de resposta decodificada. O teste no navegador usa o mesmo contrato de metadados com perfis isolados em localhost. A checagem de acesso real continua sob as políticas vigentes de Storage e PostgreSQL. [Storage info](https://supabase.com/docs/reference/javascript/file-buckets-info) · [Controle de acesso](https://supabase.com/docs/guides/storage/security/access-control)

### Comparativo com o mesmo roteiro

A bancada da seção 9 foi repetida contra `cf447a6` e contra a Fase A, com um mestre, cinco jogadores, 16 cards, os mesmos tamanhos e quatro horas no relógio virtual. Para a comparação de implementação, as duas versões receberam os mesmos corpos PNG de teste e a mesma rota de metadados autenticados simulados. A diferença de Base64 no PostgREST tem teste de projeção separado. O total de sessão abaixo vai da entrada à quarta hora, excluindo a sonda 304, o teste artificial de evicção de assinaturas, F5 e reinício.

| Métrica nos seis documentos | Antes | Depois |
| --- | ---: | ---: |
| Assinaturas do Storage | 175 | 48 |
| Consultas de autorização/versão via Storage info | 0 | 108 |
| GETs de imagens observados no servidor | 212 | 48 |
| Respostas 200 com corpo de imagem | 174 | 48 |
| Respostas 304 de imagem | 37 | 0 |
| Corpos repetidos do mesmo asset no mesmo cliente | 84 | 0 |
| Bytes de corpos de imagem | 93.207.918 | 43.259.562 |
| Chamadas REST simuladas | 153 | 153 |
| Invocações Edge simuladas | 6 | 6 |
| Eventos Realtime injetados | 48 | 48 |

**Economia de 49.948.356 B de corpos de imagem, 53,6%**, e 84 corpos repetidos a menos no roteiro. O pool registrou **60 reutilizações**, 42 respostas de imagem armazenadas e 6.877.807 B em sete objetos por conta no ponto antes de F5, sem descarte por capacidade nesse roteiro. A rotina de pressão de assinaturas (750 chamadas locais, sem GET) ficou fora do total. A suite direcionada força o descarte LRU binário, protege consumidores ativos e verifica a deduplicação das assinaturas lentas sob pressão. Respostas 304 na versão anterior reutilizam HTTP, enquanto a nova versão suprimiu os GETs correspondentes de mídia já confirmada. Os corpos JSON de Storage info, REST e assinaturas do ensaio somaram 78.719 → 82.012 B. Esse tamanho é da fixture, e serve para identificar o custo adicional de autorização separadamente da economia de imagem.

| Operação | Bytes de imagem antes | Bytes depois | Interpretação |
| --- | ---: | ---: | --- |
| Campanha, mundo e primeira abertura de combate | 25.098.900 | 8.951.430 | A aplicação adia retratos integrais que só seriam usados como decoração. |
| Primeira abertura de ficha no trecho quente | 0 | 13.001.970 | A versão antiga já pagava esses retratos na entrada. A nova versão paga só ao abrir a ficha detalhada do roteiro. |
| Reabrir as fichas depois do TTL | 13.001.970 | 0 | Seis confirmações de Storage info, sem assinatura nem GET de imagem. |
| Reabrir o acompanhamento após TTL | 3.721.500 | 0 | Cards compactos evitam buscar originais apenas para o painel. |
| Voltar às cenas após TTL (duas trocas) | 26.517.228 | 0 | Nova confirmação de versão e reutilização dos bytes disponíveis. |
| F5 e retorno ao mundo | 22.502.400 | 8.951.430 | Nova carga fria com política de cards. |
| Fechar e reabrir o navegador | 22.502.400 | 8.951.430 | Nova carga fria. O pool pertence à página. |

No relógio virtual, alterações mecânicas comuns, movimento/rotação, notificações de foco e reconexão preservaram o mapa montado com zero GETs. A revelação de um NPC no benchmark de combate manteve as chamadas de controle e retirou a imagem integral automática de card compacto sem variante. O layout continua usando o fallback de ícone. O ensaio cobre políticas no cliente. Ele não mede CDN, latência móvel, WebSocket real, iOS/WebKit em aparelho, propagação de política em produção ou volume faturado.

### Regressão reproduzida no Tabletop real

| Evento na rota real, para seis papéis | Antes | Depois |
| --- | ---: | ---: |
| Base → Combate | 12 corpos, 2.181.564 B | 6 corpos, 432.000 B, todos da nova aparência |
| Combate → Caído | 12 corpos, 3.906.840 B | 6 corpos, 2.157.276 B, todos da nova aparência |
| Caído → Base | 12 corpos, 3.205.614 B | 0 corpos, reutilização da Base |
| PV, PE e SAN com o mapa montado | 0 GETs de mapa | 0 GETs de mapa |
| Ocultar o primeiro token | Só o mestre continua com dois tokens | Mesmo resultado. Os cinco jogadores ficaram com o companheiro e o mapa. |
| Revelar novamente o token aos jogadores | Token volta aos cinco jogadores | Token volta aos cinco jogadores. A nova autorização trouxe cinco corpos só do token revelado. |

Nas três trocas de aparência, **6.704.742 B poupados**. Os 18 corpos repetidos do token companheiro desapareceram. Posição e transformações continuaram a vir do token original. Rotação e espelhamento foram conferidos no DOM das duas versões. A alteração de escopo de conta simulada no navegador retirou todos os mapas e retratos montados e manteve o pool sem bytes após logout. No ensaio visual, a janela embutida e o retrato integral autorizado foram verificados no Edge em desktop e largura de 390 px. A altura medida do retrato foi cerca de 122 px em desktop e 146 px na largura móvel. A fixture incluiu uma ficha de vínculo vivo e fichas legadas. Em uma rodada separada nessa mesma rota, cinco jogadores reabriram a ficha 190 s após a primeira abertura. O Storage recebeu cinco consultas de versão e zero assinaturas ou GETs de imagem na reabertura. A captura usa PNG sintético. A qualidade real da arte e o WebKit em dispositivo físico permanecem itens para homologação.

O ensaio de browser usou a rota real `TabletopPage`, `TabletopWorld` e `TabletopSheetWindow`, com backend local controlado, etapas separadas por mais que o TTL, papéis distintos e viewport de desktop e largura móvel em Edge. O cenário sintético de quatro horas usa casca mínima conforme a seção 9, enquanto esta rodada exercita a troca de token e a ficha embutida na rota real. O computador de teste usa Windows, e a largura móvel simula CSS e viewport do Edge.

### Verificações, código e publicação

- `npm test` passou **363/363**. `npm run build` gerou o bundle de produção. `git diff --check` passou. Os 13 testes adicionados cobrem reutilização após TTL, deduplicação, escopo/autorização, revogação, substituição no mesmo caminho, descarte e Object URLs, cancelamento, CORS, troca de miniatura e projeção REST. A suíte existente cobre RLS, combate, visibilidade, NPCs, ficha de campanha e transforms.
- Arquivos funcionais: `src/lib/private-image-memory.js`, `src/lib/private-image-cache.js`, `src/lib/query-cache.js` e `src/components/PrivateImage.jsx`. Superfícies e autorização em `src/pages/TabletopPage.jsx`, `Dashboard.jsx`, `CampaignPage.jsx`, `CreationsPage.jsx`, `src/components/tabletop/{TabletopWorld,SceneCards}.jsx`, `src/components/encounters/{EncounterUI,EncounterInitiatives,TabletopEncounter}.jsx`, `useTabletopEncounter.js`, `src/components/character/{CharacterPortrait,CharacterSheet,TokenPanel,LegacyLinkReconciliation}.jsx`, `src/components/npcs/{FullNpcPanel,NarrativeNpcPanel}.jsx`, `src/components/creatures/CreatureSheet.jsx` e `src/components/creations/{CreationThumb,CreationImage}.jsx`. Suite específica em `tests/private-image-cache.test.mjs` e `tests/private-image-memory.test.mjs`.
- A Fase A é uma publicação somente de frontend. A configuração atual do Supabase é suficiente para a sondagem de versão confirmada. Nenhuma migração, publicação de Edge Function ou configuração externa adicional é necessária. Não houve publicação durante a implementação.
- Para publicar, revisar o diff e a variante do frontend em preview aprovado pela equipe. Verificar o carregamento binário no host autorizado com mestre/jogador, confirmar ausência de corpo em uma reabertura após TTL, conferir token oculto, ficha flutuante e retorno à cena. Se o navegador ficar no modo tradicional, checar suporte a Storage info, MIME e CORS em um asset antes de medir mais. Fazer a aprovação de produção pela Vercel, verificando o saldo antes e depois. Preservar pelo menos 150 MB e manter a implantação anterior pronta para rollback. Se houver regressão ou queda de autorização, voltar à implantação anterior e conferir a mesma sessão novamente. A manutenção da Fase B tem aprovação e reversão próprias.

### Acervo pronto para manutenção após aprovação

O inventário da ferramenta `scripts/maintain-images.mjs inventory` voltou a listar 139 objetos, 134 no catálogo, e os mesmos dez retratos pessoais sem miniatura. Foram **25 chamadas e 525.009 B de respostas decodificadas**, sem GET de imagem. A busca nos diretórios do repositório destinados a recursos, testes locais/saída e no diretório privado de manutenção localizou a cópia do piloto Bar Bode Rouco, sem localizar os originais dos demais IDs por nome. O proprietário pode indicar cópias autorizadas guardadas com outro nome e conferir pelo SHA-256 na ferramenta. A cópia do piloto permanece como referência visual e de rollback.

| Ordem para quinta | Operação preparada | Estimativa de egress necessário |
| --- | --- | --- |
| 1 | Gerar e aplicar miniatura de Viktor (`40b45825`). Conferir ficha, barra de equipe, galeria e combate. | 2,167 MB de conferência com cópia local. Cerca de 4,334 MB se o candidato precisar ser adquirido uma vez. |
| 2 | Miniaturas de Wilian (`1ddb77f8`), Mammon (`ca27867e`) e Cauã (`079ea5cb`). Somados a Viktor, quatro originais de 9.049.930 B. | 9,05 MB de conferência para os quatro com cópias. 18,10 MB com aquisição mais conferência. Descontar o que já foi realizado na etapa 1. |
| 3 | Mapas por roteiro: Cemitério (`f26a8c06`), Hospital (`be10ff2a`), Delegacia (`3c912e4b`), Igreja (`3a3b7258`) ou Hotel (`2f6c573a`). Escolher só um inicialmente. | Original de 2,94–3,71 MB para validação remota mais o destino WebP. Sem cópia, há outro GET do original para simulação. Se os quatro retratos exigirem aquisição, adiar o mapa que ultrapassar o teto de 20 MB de manutenção. |
| 4 | Tokens de Viktor (`178ce9ba`, `d75d0a94`, `2cfb2b9c`), Wilian (`b4d9594e`) e Cauã (`de687c26`). Thumb se precisar de card, candidato integral só após comparação de alpha. | Os cinco originais somam 1.534.051 B. Conferir individualmente. Se também forem adquiridos, cerca de 3,07 MB no total antes de validar destinos. |
| Controle | Bar Bode Rouco (`33e7d457`), WebP de 625.516 B. | Usar cópia local para comparação e preservar mapa ativo. |

Usar o procedimento da seção 18, com inventário recém-gerado em `%LOCALAPPDATA%/MESA/maintenance/egress-v2`, seleção por ID, `simulate --file`, backup, verificação de dimensão/alpha/texto e aprovação antes de `apply`. Para substituição integral, emitir `coverage-sql` e usar evidência recente, checar `status` e testar o rollback mantendo ambos os binários. Thumbs de retratos antigas continuam associadas ao ID da mídia. Se uma aba permanecer aberta pela manutenção, reabrir a superfície após o vencimento do cache de metadados ou recarregar uma vez para conferência. A Fase A deixa as conversões e a publicação prontas para autorização separada.


## Fase B — Preparação do acervo e automatização de uploads (01/12/2026)

### Saldo e autorização

O painel de todos os projetos exibia **4,52 GB de egress em 5 GB** e 0,112 GB de cached egress na consulta desta fase. Restavam aproximadamente **480 MB**, à precisão do painel. O ciclo encerra em **06/12/2026**. O teto inicial da manutenção é **20.000.000 B** de transferência estimada e a reserva operacional mínima é **150 MB**. A verificação de arquivos partiu do inventário do mesmo dia gerado pela ferramenta na Fase A. A preparação de mapas e os testes da Fase B usam cópias locais e ambiente de teste. A autorização para adquirir os quatro retratos foi solicitada. A Fase B ainda não efetuou GET de originais privados, alterações em produção ou publicação.

### Candidatos de mapa preparados

Encontrei em Downloads cópias dos cinco originais com o mesmo tamanho e ETag simples do inventário. O MD5 serviu para localizar a cópia correspondente. A ferramenta armazenou o SHA-256 de cada original e candidato e preparou backup em pasta privada. Antes de trocar localmente um arquivo cadastrado a partir de cópia em disco, a ferramenta confere o original remoto por SHA-256. Comparei os quatro WebP aprovados para inspeção lado a lado, em visão geral e recortes de maior diferença a 149% no Edge. Paredes, divisões, entradas e elementos examinados permaneceram legíveis. Houve variação fina de textura nas conversões com perdas. O filtro de alpha, cor e bordas barrou o Cemitério. As quatro conversões usam qualidade 0,92 do perfil de mapa e mantêm as dimensões de origem. [Comparação visual privada](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/comparacao-mapas.png>)

| Mapa | ID curto | Dimensões | Original | Arquivo preparado | Redução |
| --- | --- | --- | ---: | ---: | ---: |
| Cemitério | `f26a8c06` | 1671 × 941 | 3.708.154 B PNG | 3.708.154 B PNG preservado | 0% |
| Hospital | `be10ff2a` | 1672 × 941 | 3.102.481 B PNG | 538.584 B WebP | 82,64% |
| Delegacia | `3c912e4b` | 1672 × 941 | 3.078.113 B PNG | 532.566 B WebP | 82,70% |
| Igreja | `3a3b7258` | 1672 × 941 | 2.968.944 B PNG | 499.166 B WebP | 83,19% |
| Hotel | `2f6c573a` | 1536 × 1024 | 2.937.992 B PNG | 514.308 B WebP | 82,49% |

Os cinco mapas ativos/preparados da seleção somam **15.795.684 B** hoje e passariam a **5.792.778 B** ao ativar os candidatos, a mesma referência do Cemitério inclusa. A economia por uma carga fria de toda essa seleção seria **10.002.906 B por usuário**. Preservar os originais faria o bucket físico crescer **2.084.624 B**, o total dos destinos WebP adicionados. O Bar Bode Rouco (`33e7d457`) permanece no WebP do piloto, **625.516 B**. A RPC altera MIME e tamanho no mesmo ID e não mexe nas linhas de cena e tokens. A homologação pós-aplicação deve conferir dimensões, zoom, coordenadas, escala, rotação e espelhamento antes de liberar o lote.

Planos locais da execução `simulate-e0e1f806-231a-4d2d-aacb-b431eff35e17.json` em [diretório privado de manutenção](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b>). O Cemitério tem um plano de avaliação que preserva o PNG. O inventário anterior não apontou referências literais de caminho para os cinco mapas. A cobertura privada e o inventário atualizado continuam necessários antes da aplicação.

### Retratos, tokens, capa e próxima seleção

A busca local por nome, tamanho e ETag não confirmou os quatro arquivos. A aquisição proposta contém somente os originais abaixo, uma leitura por arquivo, com teto de 9.100.000 B incluindo a checagem de versão. Após a aquisição, a ferramenta prepara as miniaturas e as versões integrais, usando 10–30 KB e 100–250 KB como referências sujeitas à validação visual.

| Retrato | ID curto | Original | Situação |
| --- | --- | ---: | --- |
| Viktor Drakven | `40b45825` | 2.166.995 B PNG | Candidato aguarda original |
| Wilian Fonseca Lira | `1ddb77f8` | 2.210.876 B PNG | Candidato aguarda original |
| Mammon | `ca27867e` | 2.437.213 B PNG | Candidato aguarda original |
| Cauã Vilela | `079ea5cb` | 2.234.846 B PNG | Candidato aguarda original |
| **Total** | | **9.049.930 B** | |

As cinco imagens prioritárias de token permanecem sem miniatura no inventário. Custo para ler uma vez: Viktor Caído `178ce9ba` 359.546 B, Viktor Combate `d75d0a94` 351.273 B, Viktor Base `2cfb2b9c` 242.675 B, Wilian Combate `b4d9594e` 291.594 B, Cauã Combate `de687c26` 288.963 B. **Total de 1.534.051 B**. A capa ativa WebP de A Obsessão `a1671e4d` (332.120 B) precisa só de miniatura. Capa mais cinco tokens somam **1.866.171 B** de aquisição. A busca por nome, tamanho e ETag nos diretórios locais usuais e do MESA não confirmou esses seis originais. Sem o binário, nenhum ganho, miniatura ou verificação de alpha desses itens foi medido. A ferramenta usa dimensões do original na manutenção de tokens, testa todos os bytes de alpha e deixa PNG quando a integridade ou economia falham.

Depois dos quatro agentes, separar os seis retratos pessoais ainda sem miniatura (`461bea3b`, `a3447f00`, `226a3980`, `7c340284`, `88821fa4`, `cad44c9a`) por vínculo efetivo antes de adquirir. Eles somam **11.259.175 B** só de origem. Selecionar os demais tokens por vínculo ativo de cena, coleção e ficha autorizada, além da variante usada. Mapear pistas, itens e Criações com uso atual antes de preparar candidatas. Imagens históricas, proprietários sem vínculo verificado e possíveis órfãos ficam fora da seleção inicial.

### Uploads novos verificados

Todos os pontos de entrada da UI usam `ImageUploadEditor` e exportam um Blob processado no navegador antes de reservar/enviar para `mesa-images`. Retratos de personagens/NPCs/criaturas usam `portrait`, tokens de ficha/galeria/mesa/NPCs usam `token`, mapas usam `map`, capa de campanha `cover`, capa de cena `sceneCover`, pistas `clue` e Criações/imagens de itens via edição de Criações `creation`. A escolha de "imagem existente" no Tabletop cria uma referência autorizada ao asset e dispensa reenvio. O perfil genérico `other` mantém a rotina existente para casos genéricos.

- A rota reutilizável de Criação que recebe um arquivo bruto passou a decodificar e usar o perfil **de Criação**, preservando proporção e gerando miniatura. A antiga conversão de retrato nessa rota produzia apenas o Blob inteiro. A rota já preparada pelo editor continua usando o resultado do editor e não reencoda.
- Capas comparam WebP e PNG na geometria final e preservam o menor candidato compatível com os limites, sem forçar WebP quando a redução é irrelevante. Pistas agora passam pelo controle de bordas e preservam o original que já couber na mesma geometria quando a conversão degradar o detalhe. O mapa continua inteiro, sem cortes, com a proteção de detalhe existente. O token passa pelo teste de alpha do perfil. A validação de MIME e o limite de upload de 5 MiB precedem a reserva para a rota bruta de Criação.
- O Chromium decodificou e exportou imagens sintéticas nos oito perfis. Retrato (525 × 700), token (512 × 512), capa/capa de cena (1000 × 563), Criação (800 × 800) e genérico (1000 × 700) geraram WebP. Para a amostra com bordas que exigiam preservação, mapa e pista mantiveram PNG de 1000 × 700. Token e Criação preservaram o canto com alpha zero. Todos os perfis que preveem miniatura produziram WebP decodificável, entre 2.728 e 10.322 B. O mapa permaneceu sem miniatura por política do perfil. Os testes de integração verificam o payload e o registro da miniatura da rota bruta de Criação.
- A gravação do binário continua com `upsert:false`. A miniatura é registrada após o upload binário. Se o pós-upload falhar, o registro pode permanecer sem miniatura e entrar na fila de manutenção por inventário, preservando a imagem confirmada. A Fase A revalida versão no Storage e caminho do asset. Troca de extensão usa uma chave diferente no pool. Miniaturas adicionadas por manutenção entram no cache de metadados da Fase A quando as informações do asset forem renovadas. Em uma aba já aberta, reabrir a superfície após o TTL dos metadados ou recarregar uma vez em homologação.

### Ferramenta de manutenção e rollback

`scripts/maintain-images.mjs` continua usando os perfis atuais e `replace_media_asset_file_v1` para a troca integral. A ferramenta agora aceita `--change both` para miniatura e arquivo integral no mesmo plano. O manifesto preserva o backup anterior às duas ações. A etapa pode ser retomada se a miniatura gravar e o upload falhar. A promoção do WebP continua condicionada à cobertura de referências, staging sem sobrescrita, SHA-256 e comparação do cadastro pela RPC. A reversão da miniatura é vinculada ao hash exato e aos caminhos original ou aprovado.

Ao adquirir um original autorizado, a ferramenta compara ID, versão, ETag, MIME e tamanho do Storage antes e depois do GET e guarda o resultado junto do SHA-256. Uma aplicação posterior verifica o SHA-256 do backup local e a versão remota. Se continuarem correspondentes, dispensa outro GET do original. Se a versão mudou, para e exige um novo plano. Planos com cópias em disco sem recibo de aquisição conservam a verificação remota por SHA-256. O leitor hospedado exige `--allow-hosted` com a origem do inventário e `--max-read-bytes`. A ferramenta registra contagem de requisições e respostas decodificadas, uma métrica distinta da cobrança do Supabase. O limite funciona por execução. O orçamento acumulado do lote deve ser recalculado entre operações e antes de aceitar uma retomada.

### Lotes e custo

| Lote recomendado | Corpos de imagem e operação | Decisão |
| --- | --- | --- |
| Aquisição dos quatro retratos | **9.049.930 B** exatos de originais. Teto da consulta **9.100.000 B** incluindo metadados. | Autorização específica, somente leitura para preparar candidatos. |
| Aplicação dos quatro retratos e um mapa do roteiro | Se for o Hospital, **12.690.995 B** conhecidos somando a aquisição e o original/destino do mapa. Somar bytes medidos dos WebP integrais dos retratos, verificações e metadados. Cinco inventários no perfil anterior representam aproximadamente **2,625 MB**. | Confirmar o total com os candidatos e o saldo. Preservar 20 MB para toda a manutenção inicial. |
| Aplicação de todos os quatro mapas aprovados | **14.172.154 B** de leitura binária para validar os quatro originais locais e os quatro destinos remotos. Somar inventários. | Priorizar só o mapa confirmado. O Cemitério ficará em PNG. |
| Quatro retratos + quatro mapas aprovados, no mesmo lote | **23.222.084 B** conhecidos antes dos destinos dos retratos e dos metadados. Já excede o teto em **3.222.084 B**. O excesso final é esse piso mais os WebP dos retratos e todas as verificações medidas do lote. | Ampliação exige aprovação específica do valor total após medir os candidatos. |
| Tokens + capa depois | **1.866.171 B** de origem, mais destinos que passarem e metadados. | Confirmar uso na mesa e pedir aprovação do sublote antes de aquisição. |

A referência de **525.009 B** por inventário veio da Fase A e é uma estimativa de respostas decodificadas nesta fase. Upload é entrada de bytes. A leitura posterior de validação do destino é transferência de saída. Em qualquer lote incluir o consumo de retomadas ou um novo backup no orçamento. Dados decodificados pelo script, bytes de respostas do Storage e egress efetivamente contabilizado são observações distintas.

### Comandos após autorizações separadas

Na raiz do MESA, com chave administrativa já autorizada disponível no ambiente local e sem imprimir variáveis. Para os mapas, usar o arquivo de simulação citado acima. Para os retratos, executar a aquisição única indicada abaixo depois de obter autorização. A lista usa os quatro prefixos explicitamente e falha se algum ID não vier do catálogo.

~~~powershell
$work = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/phase-b'
$inventory = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'MESA/maintenance/egress-v2') -Filter 'inventory-*.json' -File |
  Sort-Object Name | Select-Object -Last 1
$catalog = Get-Content -LiteralPath $inventory.FullName -Raw | ConvertFrom-Json
$prefixes = '40b45825','1ddb77f8','ca27867e','079ea5cb'
$ids = foreach ($prefix in $prefixes) {
  $matches = @($catalog.inventory | Where-Object { $_.asset -and $_.id.StartsWith($prefix) })
  if ($matches.Count -ne 1) { throw "ID ausente ou ambíguo $prefix" }
  '--id'
  $matches[0].id
}
node --env-file=.env.admin.local scripts/maintain-images.mjs simulate --inventory $inventory.FullName --work-dir $work --limit 4 @ids --download --allow-hosted $catalog.origin --max-read-bytes 9100000
~~~

Para cada candidato aprovado, carregar a entrada da simulação referente exatamente ao ID aprovado. `coverage-sql` prepara uma consulta somente leitura para a origem, o destino, referências privadas, fila e backups. Após executá-la com acesso administrativo autorizado, salvar o JSON da coluna de cobertura em `$evidence` fora do Git. Manter `$remainingReadBytes` como saldo do teto do lote, com margem para metadados. O impacto real é registrado em `network.responseBytes` e o teto deve ser recalculado antes de usar um novo comando.

~~~powershell
$simulation = Join-Path $work 'simulate-e0e1f806-231a-4d2d-aacb-b431eff35e17.json'
$approvedPrefix = 'be10ff2a'  # Hospital. Use somente o prefixo autorizado.
$matches = @((Get-Content -LiteralPath $simulation -Raw | ConvertFrom-Json).results |
  Where-Object { $_.id -and $_.id.StartsWith($approvedPrefix) -and $_.plan })
if ($matches.Count -ne 1) { throw 'Plano ausente ou ambíguo.' }
$chosen = $matches[0]
$change = 'full'
$manifest = Get-Content -LiteralPath $chosen.plan -Raw | ConvertFrom-Json
$approval = @('--plan',$chosen.plan,'--confirm',$chosen.id,'--approve',$chosen.approve,'--allow-hosted',$manifest.origin)
node scripts/maintain-images.mjs coverage-sql --plan $chosen.plan

# Após homologar a arte, verificar a cobertura e receber aprovação para aplicar:
# 'both' somente se houver miniatura e destino integral; 'full' para mapa aprovado;
# 'thumbnail' para PNG preservado ou capa sem substituição. A última dispensa evidência de troca.
node --env-file=.env.admin.local scripts/maintain-images.mjs apply @approval --change $change --evidence $evidence --max-read-bytes $remainingReadBytes
node --env-file=.env.admin.local scripts/maintain-images.mjs status --plan $chosen.plan

# Rollback do arquivo integral com cobertura renovada:
node --env-file=.env.admin.local scripts/maintain-images.mjs rollback @approval --change full --evidence $freshEvidence --max-read-bytes $remainingReadBytes

# Reversão exclusiva da miniatura, executar o SQL gerado somente após aprovação:
node scripts/maintain-images.mjs thumbnail-rollback-sql --plan $chosen.plan
~~~

Para `--change thumbnail`, executar a linha sem `--evidence $evidence`. Uma promoção de `--change both` pode ser revertida em duas operações em qualquer ordem compatível com o manifesto e aprovação, e a reversão integral preserva a miniatura se ela continuar válida. Se houver perda de resposta, verificar `status` e o diário do plano antes de repetir. Confirme o ID, bucket privado, cena, jogadores e versão final. Quando a RPC recusar fila/conflitos, redimensionamento ou evidência antiga, interromper a promoção e preservar os dois objetos. Conservar cópia de backup privada em local separado.

### Benchmark e planejamento das duas sessões

Repeti o roteiro da Fase A no Chromium local com um mestre, cinco jogadores e quatro horas no relógio virtual. A bancada usou o tamanho medido do WebP do Hospital (538.584 B) para o mapa que antes usava o tamanho do PNG (3.102.481 B). Os demais tamanhos e o roteiro permaneceram iguais. O total exclui F5, reinício e sondas de cache. A bancada mede corpos de imagem no servidor de teste.

| Métrica | Antes | Fase A | Fase B com Hospital |
| --- | ---: | ---: | ---: |
| Bytes de imagem | 93.207.918 | 43.259.562 | **27.876.180** |
| Corpos de imagem repetidos | 84 | 0 | 0 |

Foram **15.383.382 B a menos que na Fase A (35,6%)**, equivalentes a seis cargas frias do Hospital. A redução contra a versão anterior é de 70,1% nesse cenário. A Fase B manteve 48 GETs com corpo, 48 assinaturas, 108 consultas de autorização/versão, 153 chamadas REST simuladas e seis invocações Edge simuladas. A execução terminou sem erros. O resultado parcial usa somente o candidato do Hospital e não mede a cobrança nem o tráfego de produção.

Para quinta 03/12 e sábado 05/12, alocar inicialmente **até 100 MB por sessão**, **até 40 MB para duas homologações**, **até 20 MB para manutenção** e **150 MB de reserva**. Com 480 MB nominais, sobram cerca de 70 MB para atividade normal e defasagem. São limites operacionais, não previsões de cobrança. O mesmo cenário sintético da Fase A em duas sessões frias é cerca de 86,52 MB em imagens. Com Hospital otimizado usado nas duas, o cenário parcial da Fase B é estimado em 55,75 MB. Não pressupor que Hospital estará em ambas, que os clientes terão abertos os mesmos painéis ou que a versão A já esteja publicada. Uma sessão sem repetir mapas e com uma transição prevista fica mais próxima do benchmark do que uma sessão que percorra todo o acervo. Reabrir o Usage antes de cada lote, homologação e noite de jogo, considerar a carga de ambos os dias e restringir as trocas conforme a margem. O ciclo reinicia em 06/12.

### Entrega técnica

`npm test`, `npm run build`, `git diff --check` passaram. A suíte completa aprovou **368/368 testes**.

A ferramenta atualizada roda localmente, com a RPC já usada no piloto. Não exige migração ou republicação de Edge Function. As correções de upload exigem publicação do frontend pela Vercel após homologação. Os novos testes cobrem a rota bruta de Criação com miniatura, a escolha de PNG para capa, aplicação combinada, retomada/backup e recusa de alteração remota de versão. Nenhum serviço além do Supabase e da hospedagem já existente é necessário.

### Continuação autorizada em 02/12/2026

Esta atualização substitui o orçamento e os estados de preparação de 01/12. O teto acumulado passou a **40.000.000 B**, com **150.000.000 B** de reserva mínima. Antes de ler os originais, atualizei o Usage do Supabase para todos os projetos no ciclo corrente. O painel exibia **4,532 / 5 GB de egress** e **0,112 / 5 GB de cached egress**, com cerca de **468 MB** disponíveis na franquia sem cache, à precisão e defasagem do painel. Esta etapa consistiu em leitura autorizada e preparação local. Nenhuma alteração foi aplicada ou publicada em produção.

A ferramenta leu uma vez cada um dos dez originais autorizados, que somam **10.916.101 B**. As 33 requisições, incluindo 20 comprovações de versão e três confirmações de bucket privado, retornaram **10.927.128 B**. Os 11.027 B de metadados estão incluídos no total, que ficou **172.872 B** abaixo do teto de 11.100.000 B. Originais, candidatos, hashes SHA-256 e recibos foram mantidos fora do repositório. [Registro privado da aquisição](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/aquisicao-2026-12-02.json>)

### Candidatos novos validados

| Imagem | ID | Dimensões integrais | Original (B) | Integral proposto (B) | Redução integral | Miniatura WebP (B) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Viktor Drakven | `40b45825` | 815 × 1086 | 2.166.995 | 313.370 WebP | 85,54% | 12.226 |
| Wilian Fonseca Lira | `1ddb77f8` | 900 × 1200 | 2.210.876 | 223.554 WebP | 89,89% | 7.798 |
| Mammon | `ca27867e` | 900 × 1200 | 2.437.213 | 325.774 WebP | 86,63% | 12.050 |
| Cauã Vilela | `079ea5cb` | 900 × 1200 | 2.234.846 | 235.254 WebP | 89,47% | 7.678 |
| Viktor Base | `2cfb2b9c` | 512 × 512 | 242.675 | 242.675 PNG | 0% | 18.986 |
| Viktor Combate | `d75d0a94` | 512 × 512 | 351.273 | 351.273 PNG | 0% | 27.352 |
| Viktor Caído | `178ce9ba` | 512 × 512 | 359.546 | 359.546 PNG | 0% | 29.866 |
| Wilian Combate | `b4d9594e` | 512 × 512 | 291.594 | 68.016 WebP | 76,67% | 22.154 |
| Cauã Combate | `de687c26` | 512 × 512 | 288.963 | 60.746 WebP | 78,98% | 16.728 |
| Capa A Obsessão | `a1671e4d` | 1600 × 900 | 332.120 | 332.120 WebP | 0% | 30.470 |

Os retratos foram preparados na qualidade 0,92 com geometria e enquadramento originais. Viktor e Mammon ficaram acima da faixa indicativa de 250 KB para preservar detalhes. As quatro miniaturas têm 180 × 240 px. Os cinco tokens receberam miniaturas de 320 × 320 px. Nos WebP integrais de Wilian e Cauã, o Chromium confirmou **zero diferenças de alpha** nos 262.144 pixels de cada imagem. Os três tokens de Viktor conservam o integral PNG após a reprovação dos candidatos no teste combinado de alpha, cor e bordas. A capa recebe miniatura de 460 × 259 px. A inspeção lado a lado conferiu contornos, enquadramentos e legibilidade do título no card. [Retratos](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/qa-2026-12-02/comparacao-retratos.png>) · [Tokens](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/qa-2026-12-02/comparacao-tokens.png>) · [Capa](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/qa-2026-12-02/comparacao-capa.png>)

O lote de mapas inclui Hospital, Delegacia, Igreja e Hotel Bela Serra com as medidas de 01/12. O PNG do Cemitério e o WebP do Bar Bode Rouco ficam fora do lote. As dez substituições integrais reduzem a soma dos binários ativos em **18.406.679 B** por leitura integral de toda a seleção por um cliente. Os novos objetos somam **3.311.338 B** no bucket, com os originais preservados. As dez miniaturas geradas somam **185.308 B de WebP**, armazenados no catálogo em Base64 conforme a implementação existente.

### Lotes definitivos e orçamento acumulado

| Lote futuro | Operações | Aquisição medida (B) | Originais dos mapas a verificar (B) | GET de destinos (B) | Metadados estimados (B) | Aplicação estimada (B) | Teto de leitura na aplicação (B) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 · Retratos | Quatro `both` | 9.054.291 | 0 | 1.097.952 | 2.299.072 | 3.397.024 | 3.800.000 |
| 2 · Tokens | Três `thumbnail` para Viktor e dois `both` para Wilian e Cauã | 1.539.426 | 0 | 128.762 | 3.033.801 | 3.162.563 | 3.600.000 |
| 3 · Capa | Um `thumbnail` | 333.411 | 0 | 0 | 616.265 | 616.265 | 700.000 |
| 4 · Mapas | Quatro `full` | 0 | 12.087.530 | 2.084.624 | 2.140.036 | 16.312.190 | 17.000.000 |
| **Total** | **14 assets** | **10.927.128** | **12.087.530** | **3.311.338** | **8.089.174** | **23.488.042** | **25.100.000** |

O custo acumulado estimado, incluindo a aquisição realizada, é **34.415.170 B**. Os tetos de aplicação mais a aquisição somam **36.027.128 B**, deixando **3.972.872 B** livres sob o limite de 40 MB. A conta usa 525.009 B por inventário interno de referências, os bytes Base64 exatos multiplicados pelas respostas esperadas e 10.000 B por asset para as demais respostas e cobertura. A ferramenta mede corpos decodificados. O faturamento do Supabase segue a medição do painel. Upload é entrada. Os GETs de validação dos destinos estão no orçamento de saída.

Os dez originais adquiridos têm recibo de versão e SHA-256 local confirmado. O `apply` consulta apenas os metadados deles enquanto a versão permanecer igual. A primeira conferência dos mapas vindos de cópias locais faz um GET entre duas consultas de versão e compara o SHA-256. A ferramenta salva o comprovante no diário do plano para evitar novo GET do original em retomada ou rollback. Se a versão mudar, a operação para. Cada destino é criado sem sobrescrita, lido para validação por hash e promovido pela RPC `replace_media_asset_file_v1` no mesmo ID. Os 14 assets constavam como ativos no inventário de referência, sem referência literal de caminho. A verificação recente e a cobertura privada seguem pendentes de autorização de aplicação.

### Aplicação e rollback após nova aprovação

Os 14 manifestos, 10 consultas de cobertura e 10 SQLs condicionais de rollback da miniatura foram preparados localmente. Cada entrada lista ID completo, digest, operação, arquivos e custo. [Plano definitivo por asset](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/lotes-2026-12-02.json>)

Reconfirme Usage e a reserva. Para a entrada aprovada, informe o grupo e o prefixo do ID. Defina `$maintenanceSpent` e `$lotSpent` com as respostas já medidas e `$latestEgressRemainingBytes` com o saldo atualizado, descontando as operações ainda ausentes do painel. Para `full` ou `both`, execute o SQL somente leitura em `$entry.coverageSql` e salve o JSON retornado em `$evidence` fora do Git. A evidência vale até 30 minutos. Recalcule os limites após cada leitura, inclusive se uma operação falhar.

~~~powershell
$work = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/phase-b'
$batch = Get-Content -LiteralPath (Join-Path $work 'lotes-2026-12-02.json') -Raw | ConvertFrom-Json
$lot = $batch.lots | Where-Object { $_.group -eq $approvedGroup }
$entry = $lot.entries | Where-Object { $_.shortId -eq $approvedId }
if (-not $entry -or @($entry).Count -ne 1) { throw 'Entrada ausente ou ambígua.' }
$remaining = [long](($batch.budget.maintenanceCapBytes - $maintenanceSpent),
  ($lot.applyReadCapBytes - $lotSpent), ($latestEgressRemainingBytes - 150000000) |
  Measure-Object -Minimum).Minimum
if ($remaining -lt $entry.estimatedApplicationBytes) { throw 'Saldo insuficiente para esta entrada.' }
$approval = @('--plan',$entry.plan,'--confirm',$entry.id,'--approve',$entry.approve,'--allow-hosted',$entry.origin)
$coverage = @()
if ($entry.coverageSql) { $coverage = @('--evidence',$evidence) }
$response = node --env-file=.env.admin.local scripts/maintain-images.mjs apply @approval --change $entry.change @coverage --max-read-bytes $remaining
if ($LASTEXITCODE -ne 0) { throw 'Aplicação interrompida. Antes de retomar, contabilize a métrica exibida e confira o diário.' }
$used = [long](($response -join [Environment]::NewLine) | ConvertFrom-Json).network.responseBytes
$maintenanceSpent += $used
$lotSpent += $used
$latestEgressRemainingBytes -= $used
$remaining -= $used
if ($remaining -le 0) { throw 'Sem saldo para conferir o status. Registre a resposta e revise o orçamento.' }
$status = node --env-file=.env.admin.local scripts/maintain-images.mjs status --plan $entry.plan --max-read-bytes $remaining
if ($LASTEXITCODE -ne 0) { throw 'Status não confirmado. Confira o diário e a métrica da execução.' }
$used = [long](($status -join [Environment]::NewLine) | ConvertFrom-Json).network.responseBytes
$maintenanceSpent += $used
$lotSpent += $used
$latestEgressRemainingBytes -= $used
$status
~~~

Para reverter só a miniatura, use o SQL de `$entry.thumbnailRollbackSql`. Ele protege o ID, o contexto, o caminho e o hash da miniatura. Para reverter só o arquivo integral, use `rollback --change full` com nova evidência. Para desfazer ambas as ações, remova primeiro a miniatura com o SQL condicional. Uma reversão integral com origem já comprovada tende a usar cerca de **0,54 MB** de metadados, mais Base64 se a miniatura continuar ativa. Calcule `$remaining` como o mínimo entre o saldo efetivo dos 40 MB e o saldo acima da reserva de 150 MB. Desconte cada operação antes da seguinte. Após falha parcial, confira o estado e o diário antes de retomar. Depois do rollback, lance os bytes medidos no acumulado e use o mesmo comando de status acima com o limite recalculado.

~~~powershell
node --env-file=.env.admin.local scripts/maintain-images.mjs rollback @approval --change full --evidence $freshEvidence --max-read-bytes $remaining
~~~

### Benchmark com candidatos e margem para as sessões

O mesmo roteiro local rodou com um mestre, cinco jogadores e quatro horas no relógio virtual. A configuração serviu os binários e as miniaturas reais dos candidatos nos slots exercitados. A parte comparável do roteiro visita Bar Bode Rouco e Hospital. Os WebP de Delegacia, Igreja e Hotel Bela Serra foram validados como candidatos e permanecem fora do total desse percurso. O card da capa, retratos de cards e tokens em uso podem ser atendidos pelos dados das miniaturas. Na abertura de ficha maior, os seis clientes ainda baixaram o WebP integral de Viktor (313.370 B por cliente).

| Métrica no cenário de seis clientes | Original | Fase A | Fase B parcial | Fase B com candidatos |
| --- | ---: | ---: | ---: | ---: |
| Corpos de imagem (B) | 93.207.918 | 43.259.562 | 27.876.180 | **9.398.820** |
| Respostas de imagem com corpo | 174 | 48 | 48 | **24** |
| Corpos de imagem repetidos | 84 | 0 | 0 | **0** |
| Outros corpos medidos, incluindo Base64 (B) | 78.719 | 82.012 | 81.988 | **2.673.957** |
| Soma dos corpos medidos (B) | 93.286.637 | 43.341.574 | 27.958.168 | **12.072.777** |

A Fase B com candidatos reduziu os corpos de imagem em **89,9%** frente ao original, **78,3%** frente à Fase A e **66,3%** frente à Fase B parcial. Incluindo os outros corpos medidos, a redução frente à Fase B parcial foi de **56,8%**. As miniaturas em Base64 aumentaram os corpos REST da bancada. O painel de combate manteve os 16 cards por cliente, sem imagens quebradas na inspeção. Houve um 404 de console fora das requisições de imagem monitoradas. As 24 respostas de imagem no roteiro foram bem-sucedidas. As métricas excluem F5, reinício e sondas de cache. São medidas do servidor local com fixtures e candidatos, sem inferência de cobrança em produção. [Métricas locais do benchmark](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/benchmark-2026-12-02.json>)

No saldo observado, o teto de manutenção de 40 MB, a homologação de até 40 MB no total, duas sessões de até 100 MB cada e a reserva de 150 MB somam 430 MB, deixando aproximadamente **38 MB de margem**. O painel foi consultado antes da aquisição. O consumo das sessões de 03/12 e 05/12 depende do roteiro, dos caches e da versão publicada. Reconfirme o saldo antes de cada lote, homologação e sessão.

A suíte atualizada da ferramenta aprovou **8/8 casos**, incluindo uma leitura única do mapa ao longo de aplicação, retomada e rollback, com recusa se a versão divergir. A suíte completa aprovou **368/368 testes**. O build local e a verificação de whitespace passaram. Esta continuação não exige migração, Edge Function nova ou serviço adicional.

## Aplicação definitiva da Fase B em produção — 02/12/2026

### Saldo, execução e resultado

O Usage atualizado antes da aplicação mostrava **4,532 de 5 GB** de egress sem cache e **0,112 de 5 GB** de cached egress, com aproximadamente **468 MB** de saldo nominal. O painel pode demorar até uma hora para refletir o uso. Para autorizar cada operação, descontei conservadoramente a aquisição anterior inteira, o consumo medido desta janela e os **390 MB protegidos** para reserva operacional (150 MB), homologação (40 MB) e sessões (100 MB por dia em 03/12 e 05/12). O teto global é **40.000.000 B**.

Aplicação concluída para **14/14 assets**. O catálogo passou de 23.003.631 B para 4.596.952 B de binários integrais ativos, uma economia de **18.406.679 B (18,41 MB)** em uma leitura integral de todo o conjunto. Foram aplicadas **10 miniaturas WebP** (total de 185.308 B antes do Base64) e **10 trocas integrais**. Os 3.311.338 B de destinos foram adicionados ao bucket com os originais preservados.

| Etapa contabilizada | Bytes |
| --- | ---: |
| Aquisição prévia de originais e metadados | 10.927.128 |
| Aplicação e verificação dos retratos, incluindo a tentativa inicial | 3.811.482 |
| Aplicação e verificação dos tokens | 2.847.078 |
| Aplicação e verificação da capa | 534.131 |
| Aplicação e verificação dos mapas | 16.311.560 |
| Cobertura inicial conjunta e controle final dos mapas preservados | 31.668 |
| **Transferência acompanhada, acumulada** | **34.463.047** |
| Margem de contabilização para sondas SQL de conexão e diagnóstico | 5.000 |
| **Acumulado usado para o teto** | **34.468.047** |

Dos 23.535.919 B acompanhados nesta janela, 15.398.868 B correspondem aos corpos binários, sendo 12.087.530 B de originais de mapa conferidos uma vez e 3.311.338 B de destinos validados. As demais respostas incluem listagens, catálogo e envelopes da CLI, contabilizados conservadoramente. O envio dos novos WebP é entrada e foi registrado separadamente. A franquia exibida no painel usa medição própria.

O saldo após descontar conservadoramente a manutenção ficou em aproximadamente **433,53 MB**. Desse saldo, **390 MB** permanecem reservados para sessões, homologação e operação, deixando **43,53 MB** de margem. Restaram **5,53 MB** dentro do teto de manutenção de 40 MB. Esse saldo final é calculado a partir da última leitura do painel. A sessão de navegação foi interrompida ao não conseguir confirmar a URL. A cobertura e todas as verificações subsequentes foram feitas pela CLI e pelo Storage.

| Asset | ID curto | Anterior (B) | Atual (B) | Economia integral (B) | Miniatura (B) |
| --- | --- | ---: | ---: | ---: | ---: |
| Viktor Drakven | `40b45825` | 2.166.995 PNG | 313.370 WebP | 1.853.625 | 12.226 |
| Wilian Fonseca Lira | `1ddb77f8` | 2.210.876 PNG | 223.554 WebP | 1.987.322 | 7.798 |
| Mammon | `ca27867e` | 2.437.213 PNG | 325.774 WebP | 2.111.439 | 12.050 |
| Cauã Vilela | `079ea5cb` | 2.234.846 PNG | 235.254 WebP | 1.999.592 | 7.678 |
| Viktor Base | `2cfb2b9c` | 242.675 PNG | 242.675 PNG | 0 | 18.986 |
| Viktor Combate | `d75d0a94` | 351.273 PNG | 351.273 PNG | 0 | 27.352 |
| Viktor Caído | `178ce9ba` | 359.546 PNG | 359.546 PNG | 0 | 29.866 |
| Wilian Combate | `b4d9594e` | 291.594 PNG | 68.016 WebP | 223.578 | 22.154 |
| Cauã Combate | `de687c26` | 288.963 PNG | 60.746 WebP | 228.217 | 16.728 |
| A Obsessão | `a1671e4d` | 332.120 WebP | 332.120 WebP | 0 | 30.470 |
| Hospital | `be10ff2a` | 3.102.481 PNG | 538.584 WebP | 2.563.897 | — |
| Delegacia | `3c912e4b` | 3.078.113 PNG | 532.566 WebP | 2.545.547 | — |
| Igreja | `3a3b7258` | 2.968.944 PNG | 499.166 WebP | 2.469.778 | — |
| Hotel Bela Serra | `2f6c573a` | 2.937.992 PNG | 514.308 WebP | 2.423.684 | — |

O controle final do catálogo e do ETag confirmou Cemitério em PNG de 3.708.154 B e Bar Bode Rouco em WebP de 625.516 B, ambos com seus vínculos de cena.

### Validação e incidente do piloto

A consulta de cobertura administrativa em modo somente leitura confirmou o bucket privado, RLS nas tabelas de catálogo e Storage, a RPC vigente e zero ocorrências de caminhos nos backups e nas filas aplicáveis. Cada gravação foi seguida por uma consulta focalizada. A comparação conferiu ID, proprietário, escopo de campanha/personagem, visibilidade, hash da miniatura armazenada, versão e metadados do objeto ativo, versão do original e hash das políticas. As dez trocas integrais validaram SHA-256 do destino no fluxo de manutenção e conferiram o ETag da versão ativa. As cenas e os tokens associados conservaram suas dimensões, posição, escala, rotação, espelhamento e vínculos. Os conjuntos de referências de fichas, campanhas, cenas, tokens, NPCs e outras fontes cobertas permaneceram iguais. A capa usa o vínculo direto da linha do catálogo com a campanha. Não houve teste de carga em produção.

A primeira tentativa de Viktor foi interrompida porque a `service_role` tinha a RPC de troca integral, mas não tinha permissão de `UPDATE` na coluna de miniatura. Uma leitura posterior confirmou que o catálogo e a miniatura ainda estavam no estado original. Retomei o mesmo plano com a conexão administrativa já autorizada da Supabase CLI, usando `--thumbnail-sql-cli` para gravar apenas a coluna permitida pelo plano com comparação do estado anterior, em bucket privado e com verificação por SHA-256. Nenhum grant ou política foi alterado. A RPC continuou responsável pela troca integral. Os comandos com o transporte SQL continuam usando os IDs, digests e orçamentos dos mesmos planos privados. Deixei uma verificação automatizada para o CAS da miniatura.

A tentativa interrompida contabilizou **526.544 B** pela ferramenta, além das leituras curtas de diagnóstico. O piloto retomado foi validado antes de liberar os demais retratos. As operações seguintes passaram na primeira tentativa. **Nenhum rollback foi necessário.**

Os dez originais adquiridos na preparação foram reconfirmados por metadados, sem segundo GET. Os quatro originais de mapas vindos de cópias locais tiveram uma primeira leitura remota de verificação por SHA-256. Os originais e os novos objetos foram mantidos para reversão. O diário de cada plano mantém a prova de integridade, a cópia do catálogo anterior e a referência ao SQL individual de rollback. [Registro privado da aplicação](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/producao-2026-12-02/execucao.json>) · [Planos e rollback](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-b/lotes-2026-12-02.json>)

### Publicação e homologação na Vercel

O frontend das Fases A e B está pronto para gerar um Preview para homologação. `npm test` passou com **369/369**. `npm run build` gerou `dist/` e `git diff --check` passou. As alterações estão no conjunto de trabalho local, a partir de `cf447a6`. Nenhum commit, push, Preview ou deploy de produção foi feito nesta etapa. O frontend pode usar as migrações e Edge Functions já existentes no projeto.

1. Na janela de publicação autorizada, confirme no projeto MESA da Vercel qual é a *Production Branch*. Prepare um commit revisado das Fases A e B em um branch de Preview fora dessa configuração, por exemplo `codex/mesa-fases-a-b`. Revise `git status --short` e o diff antes do commit, incluindo `src/lib/private-image-memory.js` e o teste novo. Mantenha backups, planos, logs e arquivos `.env*` fora do commit. Envie esse branch somente após autorização de publicação. O envio pode gerar automaticamente o Preview. [Deploys Git da Vercel](https://vercel.com/docs/git)
2. Confira no Preview da Vercel o SHA do commit, preset **Vite**, build `npm run build`, saída `dist` e as variáveis públicas `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no ambiente correto. Mantenha o projeto Supabase já aprovado. Use uma origem de Preview já permitida no `ALLOWED_ORIGINS` das Edge Functions e confirme o login antes de consumir a cota de homologação. Se a origem precisar ser incluída, trate a mudança como configuração separada de publicação. Faça o teste com mestre e jogador, abrindo campanha A Obsessão, ficha de Viktor, combate, tokens e um mapa, e confirme no Network que reabrir a mesma superfície na sessão reaproveita a mídia quando autorizado. Confira um caso sem acesso e um upload de Criação. Use a franquia de **40 MB** de homologação e preserve **150 MB** de reserva. [Builds](https://vercel.com/docs/builds) · [Ambientes](https://vercel.com/docs/deployments/environments)
3. Depois de homologar e autorizar produção, anote em **Deployments** a implantação que hoje atende o domínio. Faça merge do PR na *Production Branch* confirmada para que a integração Git gere a implantação de produção. Confira o SHA do merge, o status *Ready* e o domínio. Repita as verificações essenciais. Em caso de regressão, volte à implantação anterior com **Instant Rollback**. A reversão individual do acervo segue usando seus manifestos privados. [Deploys Git](https://vercel.com/docs/git) · [Instant Rollback](https://vercel.com/docs/instant-rollback)

## Fase C — Cache privado persistente no navegador (02/12/2026)

### Restauração, isolamento e arquitetura

O estado estável das Fases A e B foi preservado localmente em **`6ab590c`**, no branch **`codex/mesa-estavel-a-b`**. A Fase C está isolada em **`codex/mesa-fase-c`**. A configuração padrão continua com a persistência desativada. O pool em memória da Fase A segue atendendo o aplicativo quando `VITE_PERSIST_PRIVATE_IMAGES` está ausente ou é `false`. Nenhuma publicação, migração, escrita em produção, aquisição remota de mídia ou instalação de dependências foi executada.

A Fase C persiste apenas o **mapa integral de uma cena ativa com visibilidade para a campanha inteira**, após validação pelo cliente autenticado. O fluxo consulta `tabletop_scenes` com RLS, selecionando apenas `id` e conferindo campanha, cena, associação com o asset, estado ativo e visibilidade. Em seguida, `Storage.info` confirma acesso ao arquivo e versão vigente. Só então o pool tenta reaproveitar a memória ou o IndexedDB. Um miss válido usa a URL assinada da Fase A, confere o binário e alimenta as duas camadas. A URL assinada fica em memória. As duas consultas são deduplicadas entre consumidores da mesma operação. A duração da assinatura não invalida uma cópia cujos bytes e acesso passem pelas verificações atuais. [Supabase Storage info](https://supabase.com/docs/reference/javascript/file-buckets-info)

Mapas de cenas restritas ou preparadas, retratos, capas, tokens, pistas, NPCs e fichas mantêm o fluxo das Fases A e B. Um mapa já visto pode ficar armazenado ao sair normalmente de uma cena, e só será reutilizado quando aquela cena voltar a estar ativa, visível à campanha e autorizada. Não há prefetch do acervo. O Windows executou as verificações em um Chromium local e em emulação móvel de 390 × 844. Safari/WebKit e dispositivos físicos ficam para homologação.

### Segurança e controle por conta

- Chave de catálogo local com usuário autenticado, campanha/cena, ID do asset, caminho e variante integral. Cada entrada confronta o ID e a versão do objeto, MIME, tamanho, ETag e SHA-256. Revisões substituídas no mesmo caminho e blobs corrompidos deixam de ser reutilizáveis. Metadados e blobs ficam em stores diferentes no mesmo IndexedDB, com uma cópia persistida por chave.
- Limite de **100.000.000 B e 200 arquivos por conta** em dispositivos que informam mais de 4 GB de memória. Em dispositivos até 4 GB ou sem essa informação, o limite é **40.000.000 B e 80 arquivos**. O LRU descarta os menos recentes na mesma transação de gravação. Quota, IndexedDB bloqueado ou WebCrypto indisponível mantêm o fluxo autorizado do cache em memória.
- Logout, troca de conta, mudança de permissão, revogação de campanha, exclusão e mudança de mapa invalidam o contexto afetado. O abort bloqueia respostas antigas no pool. BroadcastChannel, com eventos de armazenamento como fallback, propaga o aviso a outras abas. Uma geração por conta no IndexedDB impede releituras e regravações que atravessam uma limpeza concorrente. A expiração da sessão, o modo offline e a ocultação da aba suspendem o mapa elegível. O retorno visível exige nova validação quando aplicável. Não há polling novo de imagens.
- Falha ao comprovar acesso à cena ou a versão impede exibir o mapa persistido. Quando o contexto e a versão já foram confirmados e o navegador não aceita o fetch binário cross-origin, o caminho tradicional da URL assinada continua disponível. Bytes anteriormente entregues ao dispositivo podem ter sido copiados. A limpeza do aplicativo não garante recuperação retroativa.
- No menu da conta, **Armazenamento local** mostra os bytes usados, a quantidade e o limite. O botão limpa apenas a persistência local da conta. O opt-out do dispositivo desabilita a persistência e limpa as cópias da conta atual. O cache em memória continua disponível. Nenhum controle remove arquivos do Supabase.

### Benchmark local

O roteiro anterior foi executado com um mestre, cinco jogadores e quatro horas virtuais por sessão. O navegador foi fechado e reaberto com o mesmo perfil no segundo dia virtual. A bancada usou as cópias locais já validadas para os candidatos presentes no roteiro e uma origem HTTP separada para as respostas de imagem, com CORS e ETag. Os valores em MB usam base decimal. F5 mede a reentrada na campanha e na mesa, sem abrir a ficha. Os corpos medidos incluem os JSONs de metadados e miniaturas. O tráfego real em produção permanece sem medição para a Fase C.

| Cenário local | GETs com corpo de imagem | Imagens (MB) | Todos os corpos (MB) | Assinaturas |
| --- | ---: | ---: | ---: | ---: |
| Original | 174 | 93,21 | 93,29 | 175 |
| Fase A | 48 | 43,26 | 43,34 | 48 |
| Fase B completa | 24 | 9,40 | 12,07 | 24 |
| Fase C, primeira sessão com cache frio | 24 | 9,40 | 12,08 | 24 |
| Fase C, F5 e reentrada na mesa | 0 | 0,00 | 0,74 | 0 |
| Fase C, reentrada após reabrir o navegador | 0 | 0,00 | 0,74 | 0 |
| Fase C, segunda sessão completa com cache quente | 12 | **2,41** | **5,09** | 12 |

Os mapas somaram **12 GETs na sessão fria e zero na sessão quente**. A segunda sessão poupou **6.984.600 B** de imagens, uma redução de 74,3% frente à primeira. Os downloads restantes pertenciam a mídias fora da política de persistência. Foram registrados 36 acertos em memória tanto na sessão fria quanto na quente, seis acertos do IndexedDB no F5 e 12 na sessão quente. Cada conta reteve dois mapas, um total de **1.164.100 B** por conta e **6.984.600 B** nos seis perfis lógicos. Nenhuma versão do roteiro da Fase C apresentou downloads repetidos ou falhas nos GETs de imagem medidos.

Cada sessão completa fez 36 verificações de cena (1.620 B de JSON) e 60 consultas de Storage info (7.164 B de JSON). O F5 e a entrada após reabrir fizeram, cada um, seis verificações de cena (270 B) e seis consultas de versão (714 B). O volume total de corpos fora dos binários na sessão fria cresceu 2.862 B em relação à medição da Fase B. A maior parte dos 0,74 MB da reentrada vem das respostas REST já existentes, inclusive miniaturas. [Métricas locais e sondas](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-c/benchmark/metricas.json>)

O roteiro incluiu abertura de ficha e combate, mudanças e retorno de cena, expiração de assinatura, estados e compartilhamento/ocultação de identidade. A bateria complementar verificou duas abas reais no mesmo perfil, revogação de campanha, troca de versão no mesmo caminho, troca de conta, logout, falha de conexão, ausência de IndexedDB, opt-out e flag global desligada. O teste automatizado de IndexedDB nativo cobre quota, LRU, corrupção de mesmo tamanho, descarte de versão, limpeza e bloqueio de gravações atrasadas. CORS e Object URLs foram exercitados entre origens locais. A homologação ainda precisa confirmar os cabeçalhos de Storage, o domínio autorizado de Preview e a compatibilidade em aparelhos reais.

### Arquivos e verificação

- `src/lib/private-image-persistence.js` implementa IndexedDB, verificação de hash, isolamento, quota e descarte.
- `src/lib/private-image-memory.js` e `src/lib/private-image-cache.js` integram a camada persistente ao pool, ao guard de cena e à invalidação entre abas.
- `src/components/PrivateImage.jsx`, `src/components/tabletop/TabletopWorld.jsx` e `src/pages/CampaignDeletionPage.jsx` ligam a política ao mapa e aos eventos de sessão e campanha.
- `src/components/LocalImageStorage.jsx`, `src/components/Shell.jsx` e `src/theme.css` adicionam os controles no menu da conta.
- `tests/private-image-persistence.test.mjs` cobre segurança e armazenamento nativo. `.env.example` documenta a flag desligada.

A suíte completa aprovou **375/375 testes**. `npm run build` e `git diff --check` passaram. A sonda com flag desligada repetiu o caminho em memória sem consulta adicional de cena.

### Preview, rollback e previsão para as sessões

1. Depois de autorização de publicação, envie `codex/mesa-fase-c` como branch de Preview na Vercel. No ambiente **Preview** desse branch, configure `VITE_PERSIST_PRIVATE_IMAGES=true`. Vite incorpora a opção no build. Uma alteração de valor exige novo build. Preserve as variáveis públicas existentes do Supabase e use uma origem já autorizada para login e Edge Functions. [Ambientes da Vercel](https://vercel.com/docs/deployments/environments) · [Variáveis no Vite](https://vite.dev/guide/env-and-mode)
2. Homologue com mestre e jogador. Confira o mapa ativo no Chromium desktop e em um aparelho móvel. Abra uma cena compartilhada, faça F5 e reabra o navegador com o mesmo perfil. Confirme que só há consultas pequenas quando o mapa continua autorizado. Em uma segunda conta, retire acesso à cena ou à campanha e confira que o mapa não reaparece, inclusive em outra aba. Repita uma troca de imagem e teste limpeza e opt-out pelo menu. Confira os cabeçalhos da resposta do Storage e uma renderização com `blob:`. Faça a verificação de uso com o teto de **40 MB** já reservado para homologação.
3. Para voltar à operação estável, mantenha `VITE_PERSIST_PRIVATE_IMAGES=false` em produção. Se necessário, gere Preview a partir de `codex/mesa-estavel-a-b` ou volte à implantação A+B conhecida na Vercel. A opção no menu corta a persistência no dispositivo e limpa as cópias da conta atual. Nenhuma das alternativas exige migração SQL ou publicação de Edge Functions. [Rollback na Vercel](https://vercel.com/docs/instant-rollback)

Para quinta-feira **03/12** e sábado **05/12**, planeje até **100 MB por sessão**, **40 MB para homologação** e **150 MB de reserva**, com a Fase C desligada até o Preview ser aprovado. O último saldo conservador documentado era **433,53 MB**, com cerca de **43,53 MB de margem** acima desses 390 MB naquele momento. Duas rodadas comparáveis da Fase B representam cerca de **24,15 MB** em corpos locais. Se o Preview for homologado e as seis contas repetirem o mesmo roteiro no mesmo perfil do navegador, as duas sessões da Fase C correspondem a cerca de **17,17 MB** em corpos locais, incluindo metadados e sem contar o F5 de diagnóstico. Reconfirme o Usage antes das sessões. O perfil, os mapas usados e o comportamento dos jogadores podem mudar o volume.

## Fase D — Preview e homologação final (02/12/2026)

### Implantação, configuração e saldo

O Preview está **Ready** na Vercel para o commit `0cb4394` no branch `codex/mesa-fase-d-preview`. Esse commit dispara o build com as variáveis exclusivas do branch. O conteúdo do aplicativo é idêntico ao commit da Fase C `4f79692`. O ambiente recebeu apenas as duas variáveis públicas do Supabase e `VITE_PERSIST_PRIVATE_IMAGES=false`. O primeiro build, de `4f79692`, foi gerado antes de adicionar essas variáveis. Use o alias do branch ou a implantação `0cb4394`. [Preview do Mesa](https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app/) · [Implantação específica](https://vercel.com/marcrisfilhos-projects/mesa/FBbVpthqDiPRobCnB6gEzanYP4mj)

A Vercel continua servindo a produção do branch `main` no commit `cf447a6`, implantação `2X4GqxboBMMLCSp7bDshtARN3gQR`. Nenhuma promoção, migração ou republicação de Edge Functions foi feita. [Implantação de produção preservada](https://vercel.com/marcrisfilhos-projects/mesa/2X4GqxboBMMLCSp7bDshtARN3gQR)

A última leitura do Usage da organização, antes das sondas, mostrava **4,562 de 5 GB** de Egress e **0,112 de 5 GB** de Cached Egress. O saldo nominal de Egress é **438 MB**. Reservar 100 MB para 03/12, 100 MB para 05/12, 150 MB de operação e até 40 MB de homologação deixa **48 MB de margem** pela leitura do painel. O painel pode apresentar até uma hora de defasagem.

### Homologação observada

Na verificação inicial, o aplicativo serviu a tela de login no alias do Preview. A sonda sem credenciais encontrou um bloqueio de origem no login. A origem exata do alias não consta do `ALLOWED_ORIGINS` de `private-auth`. O preflight da mesma função para o domínio de produção funciona. A alteração aguardava autorização nessa primeira verificação. A leitura administrativa permitiu preservar o valor vigente, e a liberação posterior está registrada abaixo.

| Verificação real | Resultado | Bytes de corpo do Supabase |
| --- | --- | ---: |
| `OPTIONS` de `private-auth` com origem do Preview | HTTP 403 sem autorização CORS | 94 |
| Controle `OPTIONS` da mesma função com a origem de produção | HTTP 204 e a origem de produção autorizada | 0 |
| `OPTIONS` do endpoint de assinatura do Storage com origem do Preview | HTTP 200 com `Access-Control-Allow-Origin: *` | 0 |
| **Total das sondas HTTP** | **Zero GETs e zero corpos binários de mídia** | **94** |

Os 94 B são corpos observados na sonda, sem cabeçalhos. O painel mede faturamento separadamente. O êxito do preflight de assinatura indica que o endpoint responde a CORS. O download de um objeto privado e sua conversão para `blob:` requerem login e ainda não foram exercitados nesse ambiente. A interface pública do Preview, as rotas de testagem local e os testes automatizados são verificações distintas da homologação autenticada. [Recibo privado das sondas](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-d/preflight-2026-12-02.json>)

| Pauta | Situação |
| --- | --- |
| Entrada do Preview e formulário de login | Formulário exibido. Autenticação bloqueada pelo `403` de origem. |
| Campanha, retratos, miniaturas, mapas, transparência, tokens, capas e placeholders | Pendente em Preview com mestre e jogador. Nenhum aceite visual concedido a partir da bancada. |
| Ficha normal/flutuante, combate, iniciativa, PV/PE/SAN, rolagens, movimento e aparências | Pendente em Preview. Execute alterações em dados de teste autorizados. |
| Troca de cena, Realtime, identidades/status ocultos e escopos mestre/jogador | Pendente em Preview com duas sessões legítimas. |
| GET cross-origin, Object URL, deduplicação e reuso após expiração | Pendente com mídia privada autorizada. O preflight de assinatura foi aprovado. |
| Fase C, IndexedDB, F5, novo dia, nova aba, troca de conta, logout, revogação, offline, limpeza, opt-out e mobile | Evidência local da Fase C na seção anterior. Pendente o Preview com flag ligada após aceite de A+B. |
| `npm test`, `npm run build` e `git diff --check` | **375/375**, build aprovado com flag desligada e diff limpo. Nenhuma funcionalidade acrescentada. |

Roteiro de retomada. Após liberar a origem exata, confira `OPTIONS 204` com a origem do alias. Abra mestre e jogador em perfis separados e entre com contas autorizadas. No Network, mantenha cache normal, ative Preserve log e filtre por `/storage/v1/` ao acompanhar corpos e contagem de GETs. Para A+B, use uma campanha de teste autorizada ou uma leitura controlada de A Obsessão. Comece com um mapa ativo, uma ficha e um token. Reabra uma vez após 120 s, compare o tamanho transferido e as requisições de versão, volte à cena anterior e confira os placeholders em superfícies que deveriam mostrar imagem. Confirme a aparência e transparência nas escalas reais. Separe o teste de operações de jogo na mesa de teste. Verifique que o jogador não vê identidades/status ocultos. Some os corpos de respostas do Supabase dos dois perfis e interrompa antes de exceder 40 MB ou de reduzir o saldo abaixo de 350 MB.

Somente após aprovação de A+B, altere `VITE_PERSIST_PRIVATE_IMAGES` para `true` no **Preview do branch `codex/mesa-fase-d-preview`** e gere novo build do branch. Use o mesmo alias para repetir o conjunto reduzido de validações com cache quente. Confirme a exclusão de retratos, tokens, NPCs e pistas do IndexedDB. Valide revogação entre abas, logout e troca de conta, falha de conexão e limpeza. Use um dispositivo móvel real para concluir o gate de compatibilidade. Para quinta-feira, mantenha **Fase C desligada**. O Preview atual ainda não reúne evidência para promoção.

### Liberação da origem exata do Preview

Em 02/12/2026, com autorização do proprietário, editei exclusivamente o secret `ALLOWED_ORIGINS` do projeto MESA no Supabase, seção **Edge Functions → Secrets**. A Edge Function `private-auth` lê a lista em `index.ts` e recusa origens fora da lista em `handler.js`. O SHA-256 remoto confirmou que o único valor anterior era `https://mesa-pi-lilac.vercel.app`. Mantive esse valor e acrescentei somente `https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app`, sem wildcard. O SHA-256 remoto depois da mudança correspondeu ao valor com as duas origens. As configurações de RLS e CORS não foram desativadas.

Usei a Supabase CLI administrativa já autenticada, com projeto explícito e um arquivo de configuração fora do repositório contendo somente `ALLOWED_ORIGINS`. A primeira chamada de gravação sem confirmação explícita da CLI não alterou o estado. A segunda passou com `--yes` depois de confirmar novamente o valor vigente. O secret entrou em vigor na função já implantada. [Secrets de Edge Functions](https://supabase.com/docs/guides/functions/secrets)

~~~powershell
$phaseD = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/phase-d'
supabase secrets set --remote=vksrkkaeeeadhvikohyl --env-file (Join-Path $phaseD 'allowed-origins-preview.env') --yes
~~~

Comando de rollback da configuração de origem após autorização, se o valor remoto continuar sendo exatamente o definido acima:

~~~powershell
$phaseD = Join-Path $env:LOCALAPPDATA 'MESA/maintenance/phase-d'
supabase secrets set --remote=vksrkkaeeeadhvikohyl --env-file (Join-Path $phaseD 'allowed-origins-rollback.env') --yes
~~~

| Preflight real de `private-auth` após a mudança | Status | CORS | Corpo |
| --- | ---: | --- | ---: |
| Alias exato do Preview | 204 | O próprio alias | 0 B |
| Origem de produção | 204 | A própria origem de produção | 0 B |
| Origem externa de controle | 403 | Cabeçalho ausente | 94 B |

Os 94 B referem-se ao corpo da sonda negativa. Somados à sonda anterior, são **188 B de corpos medidos e zero GETs de mídia**. O painel atualizado continuou mostrando **4,562 / 5 GB**, aproximadamente **438 MB** disponíveis. Permanecem reservados 100 MB por sessão, 150 MB para operação e até 40 MB para homologação. A margem nominal é 48 MB. [Recibo privado do preflight](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-d/preflight-after-allowlist.json>)

O bloqueio de CORS no endpoint de login foi resolvido. A retomada da homologação autenticada foi feita com sessões abertas pelo proprietário no [Preview](https://mesa-git-codex-mesa-fase-d-preview-marcrisfilhos-projects.vercel.app/), uma de mestre e outra de jogador em perfis isolados. A flag permanece `false` no Preview. O commit continua `0cb4394` e a produção permanece em `cf447a6`. A promoção segue condicionada ao aceite da homologação e à aprovação final.

### Homologação autenticada do frontend A+B

O mestre e o jogador abriram sessões autenticadas no alias do Preview, respectivamente na janela normal e em uma janela privada. A sessão de mestre mostrava a navegação de campanhas. A sessão de jogador exibiu o personagem atribuído, a miniatura de Wilian e a capa de A Obsessão. A ficha normal de Wilian abriu com o retrato renderizado e os campos de perícias e recursos.

No perfil de jogador, mantive o cache normal do navegador e filtrei o Network pelo domínio do Supabase. Até voltar da ficha à biblioteca, o DevTools marcou **157.930 B transferidos** e **366.481 B de recursos** para as **25 requisições** filtradas. O registro inclui a atividade capturada desde a abertura do Network, e o tamanho transferido inclui cabeçalhos. Somadas separadamente, as sondas de CORS anteriores mediram **188 B de corpos**. O saldo de referência continua sendo **438 MB**, com 350 MB reservados e teto de homologação de 40 MB. A medição não inclui eventual tráfego posterior ao encerramento do controle do navegador.

O controle do Brave no Windows foi interrompido durante a abertura do Tabletop porque a ferramenta não conseguiu determinar a URL com confiança. Mapas, tokens em cena, ficha flutuante, combate, Realtime, ocultação de identidade, GETs binários cross-origin, Object URLs, reuso em memória e duplicação de downloads ainda aguardavam aceite manual quando a verificação assistida foi encerrada. A validação de permissões nesta rodada se limita à navegação visível de cada perfil. A capa, a miniatura e a ficha normal observadas não apresentaram falhas visuais. A Fase C segue desativada. Nesse momento, a produção ainda servia `cf447a6` e a publicação aguardava o aceite manual documentado abaixo.

### Promoção e rollback

Após a homologação autenticada e autorização de produção, confirme a implantação e o SHA testados, a flag de Production ausente ou `false` e a origem de produção ainda aceita pelo Supabase. Em **Deployments**, abra ações do Preview aprovado e selecione **Promote to Production**. Confira o ambiente da confirmação, conclua a verificação da conta se solicitada e aguarde o novo build com as variáveis de produção. Confirme `Ready`, o domínio `mesa-pi-lilac.vercel.app` e o SHA. Faça o login e uma checagem curta como mestre e jogador. Evite disparar simultaneamente um segundo build pelo branch `main`. [Promoção na Vercel](https://vercel.com/docs/deployments/promoting-a-deployment)

Para desfazer a publicação, selecione **Instant Rollback** na implantação anterior `2X4GqxboBMMLCSp7bDshtARN3gQR` em **Deployments**. Confira o domínio ativo, o SHA `cf447a6` e o preflight de produção. Isso reverte somente o frontend. O estado de mídia aplicado na Fase B tem rollback individual e procedimentos próprios. Para continuar com um frontend A+B sem incluir o código C, gere outro Preview a partir do ponto local `6ab590c` e homologue-o antes de qualquer promoção. [Instant Rollback](https://vercel.com/docs/instant-rollback)

Comandos para conferir o SHA publicado no Preview:

~~~powershell
git fetch origin
git rev-parse origin/codex/mesa-fase-d-preview
git diff 4f79692 origin/codex/mesa-fase-d-preview --check
git ls-remote origin refs/heads/main
~~~

Comandos opcionais para gerar um Preview isolado de restauração A+B, caso seja necessário e autorizado:

~~~powershell
git switch --create codex/mesa-restauracao-a-b 6ab590c
git push --set-upstream origin codex/mesa-restauracao-a-b
~~~

O `push` acima pode disparar um Preview automático. Use variáveis de Preview próprias para esse branch. A promoção e o rollback do domínio de produção são operações no painel da Vercel. [Deploy pelo Git](https://vercel.com/docs/git)


### Aceite da homologação manual

Em 02/12/2026, o proprietário aprovou os testes funcionais manuais das Fases A e B no Preview `0cb4394`, nas contas de mestre e jogador, com a Fase C desativada. O aceite cobre imagens, mapas, tokens, fichas, combate, Realtime, permissões e o reaproveitamento de imagens em memória.

| Evidência do DevTools relatada pelo proprietário | Mestre | Jogador |
| --- | ---: | ---: |
| Downloads integrais do mapa Bar Bode Rouco | 1 | 1 |
| Tamanho do download integral | 626 KB | 626 KB |
| Demais requisições observadas | ≈ 1,1 KB cada | ≈ 1,1 KB cada |

Os dois perfis entraram e saíram do Tabletop várias vezes e repetiram o fluxo após mais de cinco minutos. Cada perfil reaproveitou a imagem sem outro download integral. Os dois downloads integrais somam aproximadamente **1,252 MB** no DevTools. A contagem das requisições menores e o Egress total da janela manual não foram informados. Com o aceite funcional e de rede, o proprietário autorizou a publicação em produção com o cache persistente desativado.

### Publicação definitiva e encerramento

Em 02/12/2026, o `main` remoto recebeu o commit aprovado `0cb4394` por fast-forward. A Vercel reaproveitou o deploy de Preview associado ao SHA e o domínio oficial continuou servindo o build anterior. O commit de publicação `e7de81a` recebeu um SHA novo, com árvore Git idêntica à aprovada. `git diff --exit-code 0cb4394 e7de81a` confirmou a identidade dos arquivos antes do envio ao `main`. [Comportamento de builds da Vercel](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step)

Às 15h19 BRT, as rotas `/` e `/app` do domínio oficial retornaram HTTP 200 com o novo bundle `/assets/index-Bmrmebmw.js`. O JavaScript também retornou 200, aponta para o projeto Supabase esperado e confirma o cache persistente desativado. A configuração compilada não contém `VITE_PERSIST_PRIVATE_IMAGES` e a ativação exige o valor textual `true`. A homologação autenticada de mestre e jogador foi feita pelo proprietário no Preview. A verificação no domínio oficial cobriu as rotas, o bundle e o preflight de autenticação. [MESA em produção](https://mesa-pi-lilac.vercel.app/) · [Recibo privado da publicação](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-d/production-release-2026-12-02.json>)

Após a verificação do frontend, a Supabase CLI alterou apenas `ALLOWED_ORIGINS`, removendo a origem temporária do Preview. O digest remoto voltou ao valor anterior à homologação. Às 15h20 BRT, o preflight de `private-auth` retornou **204 com o cabeçalho CORS exato** para o domínio oficial e **403 sem cabeçalho CORS** para o Preview. Permissões, RLS e Edge Functions permaneceram intactas. [Recibo privado do preflight](../../<C:/Users/Usuario/AppData/Local/MESA/maintenance/phase-d/preflight-after-preview-removal.json>)

A verificação de encerramento fez **zero downloads de mídia do Supabase**. O preflight positivo teve corpo vazio e o negativo transferiu 94 B de corpo. As sondas de CORS da Fase D documentadas acima somam 282 B de corpos. Os valores dos downloads manuais e da captura assistida permanecem registrados separadamente, com seus respectivos escopos de medição.

| Egress no painel da organização, todos os projetos | Usado | Franquia | Disponível aproximado | Excedente |
| --- | ---: | ---: | ---: | ---: |
| Sem cache | 4,56 GB | 5 GB | 440 MB | 0 GB |
| Com cache | 0,11 GB | 5 GB | 4,89 GB | 0 GB |

Leitura da captura enviada pelo proprietário em 02/12/2026, no ciclo de 06/11 a 06/12/2026. O painel exibe valores arredondados e atualização horária. O saldo sem cache comporta as reservas de **100 MB para 03/12**, **100 MB para 05/12** e **150 MB operacionais**. A margem nominal é de aproximadamente **50 MB** mesmo descontando, por prudência, os **40 MB integrais** do teto de homologação.

A validação do mesmo conteúdo de código registrou **375 testes aprovados** em `npm test` e build aprovado em `npm run build`, com persistência desativada. `git diff --check` passou no encerramento.

O frontend anterior permanece como ponto de rollback em `cf447a6`, com a tag Git local `mesa-fase-d-rollback-cf447a6`. Para reverter o domínio, abra a implantação anterior em **Deployments** e selecione **Instant Rollback**. Depois confirme o domínio e o preflight de produção. O rollback do frontend preserva a configuração de origem de produção e os 14 assets da Fase B. [Implantação anterior](https://vercel.com/marcrisfilhos-projects/mesa/2X4GqxboBMMLCSp7bDshtARN3gQR) · [Instant Rollback da Vercel](https://vercel.com/docs/instant-rollback)

~~~powershell
git ls-remote origin refs/heads/main
git diff --exit-code 0cb4394 e7de81a
git show -s mesa-fase-d-rollback-cf447a6
git diff --check
~~~

## Medição local da Fase C2

Em uma reabertura de seis perfis simulados, os binários da C2 caíram de **6.205.384 B** para **1.447.000 B**, com **33 downloads integrais a menos** e **4.759.403 B** de economia líquida, incluindo os metadados da fixture. A primeira carga manteve os mesmos bytes de imagem. A medição não consumiu mídia do Supabase. A C2 foi publicada em 04/12/2026 após os testes automatizados e com autorização explícita para manter a homologação manual adicional pendente. O deploy estável da Fase C permanece disponível para rollback. [Escopo e benchmark](RELATORIO_FINAL_MESA_LOW_EGRESS.md#35-fase-c2-expansão-controlada) · [Publicação e rollback](RELATORIO_FINAL_MESA_LOW_EGRESS.md#37-publicação-da-fase-c2)

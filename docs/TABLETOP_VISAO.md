# Visão, paredes e lanternas do Tabletop

Estado: **publicado em 20/12/2026**, com autorização do Marcris: migração `20261224120000` aplicada, `VITE_TABLETOP_VISAO=true` em Production e deploy `mesa-feje4jql9`. Toda cena começa em Livre. Falta homologar com login real e em celular físico.

## Como usar

**Mestre.** Painel do Mestre, aba Cena, bloco *Visão e luz*.

1. *Desenhar paredes* abre o editor ao lado do mapa. Clique ponto a ponto; `Enter`, `Esc` ou clique duplo termina; `Shift` trava em 45°. As pontas encaixam em outros pontos, em paredes e nas bordas do mapa.
2. *Porta* abre um vão na parede clicada. Uma porta secreta parece parede para os jogadores até você revelar.
3. *Selecionar* move pontos (arraste ou setas), divide e apaga. `Ctrl+Z` e `Ctrl+Shift+Z` desfazem e refazem. Parede solta (que não fecha nada) é permitida e não gera aviso desde 25/12/2026.
4. *Testar como* mostra o rascunho pelos olhos de um jogador. *Publicar* envia paredes, modo, alcance, abertura e distância de porta de uma vez. *Versões publicadas* restaura uma das últimas 20.
5. Durante a sessão, o mesmo bloco troca o modo, abre, fecha e revela portas, mostra *Ver como*, liga ou desliga os sinais e envia ruídos.

| Modo | O que o jogador vê |
| --- | --- |
| Livre | O mapa inteiro, como sempre foi. É o padrão de toda cena antiga ou nova |
| Claro | 360° em volta do próprio marcador, até a primeira parede |
| Escuro | Só a parte da visão que cai dentro do feixe da lanterna |

**Jogador.** A faixa *Minha visão* liga e desliga a luz (`T`), mira (`G`, depois clique ou arraste; ou segurando a roda do mouse no mapa), gira de 5 em 5° pelos botões ou pelas setas (1° com `Shift`) e centraliza a câmera. O marcador e a arte não se movem nem giram. Clicar numa porta fechada envia um pedido ao mestre. *Apontar* marca por 3 segundos um ponto que a pessoa vê, e só aparece para quem também vê.

## Opções dos jogadores (parte 2, 21/12/2026)

Estado: **publicado em 21/12/2026** com a migração `20261225120000_tabletop_vision_allies.sql` e o deploy `mesa-cwqwaa04f`.

- **Mirar com a roda do mouse**: no Escuro, segurar o botão do meio no mapa aponta a lanterna para o cursor; soltar grava a direção (1 gravação). O modo Andar com WASD foi publicado e retirado no mesmo dia, a pedido do Marcris.
- **Círculo pequeno**: no Escuro cada um enxerga em volta de si, com ou sem lanterna, até `0,1 × menor lado do mapa` (cerca de um token de raio), sempre respeitando as paredes.
- **Luz dos aliados**: o que a lanterna de outro jogador ilumina aparece para quem tem linha de visão até o trecho. A direção nova chega por um aviso de Realtime (`mesa-visao-luz-<cena>`) quando a pessoa solta a mira, sem nova leitura da cena. A leitura inicial traz a lanterna de todos os tokens de jogador visíveis.
- **Borda gradual**: o feixe é uma imagem de 384 px feita uma vez por abertura, com o brilho caindo nos 12° de cada lado e a partir de 55% do alcance. Nunca clareia além do cone e do alcance que valem para a regra.

O servidor faz a mesma conta em `private.vision_sees` (sinais e pedidos de porta). Bancada: `node scripts/vision-lab/players-shots.mjs pasta`.

| Medida (bancada local, Chrome sem janela) | Resultado |
| --- | --- |
| Quadro com a lanterna seguindo o mouse, duas lanternas e o círculo | P95 de 7,1 ms (com camadas de gradiente eram 21 a 28 ms) |
| Rede ao mirar | 1 gravação ao soltar e 1 aviso de cerca de 100 B por pessoa conectada |

Reversão: `supabase/rollbacks/20261225120000_tabletop_vision_allies.sql` devolve as duas funções à versão anterior. O site novo continua funcionando com o banco antigo, só sem o círculo e a luz dos aliados nas contas do servidor.

## Salas

Estado: salas retangulares **publicadas em 21/12/2026** (`20261226120000_tabletop_rooms.sql`). Salas de qualquer formato, *Marcar sala*, lista de salas, *Apagar tudo* e zoom na Central em 22/12/2026 (`20261227120000_tabletop_room_areas.sql`).

- **Sala é uma área.** Desde a `20261227120000` a sala é `{id, name, points}` (polígono) em `tabletop_scene_vision.rooms`. As paredes são paredes comuns. As portas da sala são as que estão na borda dela (até 1,5 px), calculadas ao publicar. As salas antigas (campo `room` nas paredes) continuam valendo e viram salas novas quando o mestre abre o editor e publica.
- **Desenhar.** Ferramenta *Sala*: clique num canto e depois no canto oposto. Saem quatro paredes ligadas e a área da sala.
- **Marcar sala.** Ferramenta *Marcar sala*: clique dentro de um lugar já cercado de paredes (qualquer formato). O editor acha a área fechada sob o clique (`enclosureAt`), junta os quartos menores que abrem para ela por uma porta e cria a sala. Lugar com fresta não vira sala: o aviso manda fechar as frestas.
- **Porta obrigatória.** Sala sem porta na borda fica vermelha, o aviso fica na barra e *Publicar* trava. O servidor também recusa.
- **Lista de salas** na barra do editor: nome (só o mestre vê), quantas portas, *Mostrar no mapa*, *Deixar de ser sala* (as paredes ficam) e *Apagar a sala e as paredes dela* (poupa paredes usadas por outra sala). Clicar no vazio dentro de uma sala com *Selecionar* a escolhe na lista.
- **Apagar tudo** apaga paredes, portas e salas do rascunho de uma vez, com confirmação. *Desfazer* traz de volta.
- **Zoom.** No Tabletop a roda já dava zoom. Na janela da cena da Central do Mestre, o editor ganhou roda do mouse (no ponto do cursor), botões −/+/mapa inteiro e arrastar com *Mover mapa*, com o meio do mouse ou no vazio com *Selecionar*. Até 800%.
- **Oculta e inacessível.** Enquanto todas as portas da sala estão fechadas, quem não tem token lá dentro vê um bloco escuro no formato da sala, sem contorno nem marca de porta (desde 26/12/2026), e os tokens de dentro nem são montados. Nenhum jogador entra nem sai: o arraste volta com aviso e o servidor recusa o movimento (gatilho em `tabletop_tokens`). O mestre move à vontade. Vale em Livre, Claro e Escuro.
- **Sala dentro de sala.** Um hospital fechado esconde também os quartos. Com o hospital aberto, cada quarto fechado continua oculto. Um quarto oculto dentro de outra sala oculta não é desenhado.
- **Quartos vizinhos com porta entre eles (desde 26/12/2026, migração `20261230120000`).** Abrir só a porta entre dois quartos não abre nenhum deles para o corredor: os dois viram um grupo (`group` em `read_tabletop_rooms`), quem está num deles vê e anda pelo outro, e o grupo só abre por uma porta que leve para fora dele. A mesma regra vale em `closedRooms`/`hiddenRooms`/`roomBlocks` e em `private.room_all`/`private.room_move_blocked`. Reversão: `supabase/rollbacks/20261230120000_tabletop_room_groups.sql`.
- **Portas das salas em Livre (desde 26/12/2026, migração `20270101120000`).** Em Livre com salas, o jogador recebe as portas que ficam na borda de alguma sala e vê o botão das fechadas, menos as do miolo de uma sala oculta para ele (a entrada do prédio fechado aparece). Ele pede para abrir quando está ao alcance; o servidor confere com `private.room_door_ids` e `private.room_door_hidden`. Paredes e portas soltas, fora de sala, não fecham nada em Livre e continuam valendo em Claro e Escuro. Reversão: `supabase/rollbacks/20270101120000_tabletop_room_doors_free.sql`.
- **Sem paredes repetidas.** A ferramenta Sala e a Parede reaproveitam a parede que já existe na mesma linha (até 11 px de tela): só o trecho que falta vira parede, e os cantos da sala encaixam nas paredes de lá. Porta ganha de parede, então nenhuma parede fica por cima de porta. Ao abrir o editor, um mapa antigo com paredes repetidas é arrumado (`tidyPlan`) e o mestre vê o aviso para publicar.
- **Central do Mestre.** A janela da cena lê as salas (`read_tabletop_rooms`) junto com as paredes. Antes abria o editor sem as salas e publicar dali apagava as salas.
- **Marcar sala cria os quartos.** Um clique no corredor marca a área toda e também cada quarto que abre para ela por uma porta, inclusive quartos soltos no meio do corredor. Área já marcada (mesmo com outro desenho de pontos) não é repetida.
- **Quem já estava dentro fica.** Fechar a porta com um token de jogador lá dentro não o tira de lá: ele continua enxergando a sala e anda dentro dela, mas não sai até a porta abrir. Com a porta fechada, nenhum jogador entra nem coloca token lá; o mestre continua livre.
- **Mestre.** Contorno tracejado com etiqueta *nome (ou Sala N), fechada/aberta* e quantos jogadores estão dentro. As portas aparecem no mapa e no painel também em Livre quando a cena tem sala.

Limites: como o resto da visão, a cobertura protege a tela. A posição dos tokens dentro da sala ainda chega ao navegador. A conta usa o centro do token.

Impacto de recursos: o jogador faz 1 leitura pequena a mais (`read_tabletop_rooms`) junto de cada leitura da visão, que já acontece só quando o mestre publica ou mexe numa porta. Cerca de 100 bytes por sala retangular, até alguns KB numa sala de muitos cantos. Desde a `20261227120000` o mestre também lê as salas (para os nomes), mas só quando a revisão muda. Mover token ganha uma consulta à linha da visão da cena, no próprio banco. *Marcar sala*, zoom e *Apagar tudo* são só no navegador. Nenhuma imagem, canal ou serviço novo.

Publicação: aplicar `20261226120000` depois de `20261224120000`, e `20261227120000` depois dela e antes do site novo (o site novo manda `rooms` ao publicar; sem a migração, as salas novas seriam perdidas). Reversão: `supabase/rollbacks/20261227120000_tabletop_room_areas.sql` (guarda as salas em `vision_backup.tabletop_room_areas`) e depois `supabase/rollbacks/20261226120000_tabletop_rooms.sql`. Testes: `node --test tests/tabletop-rooms.test.mjs tests/tabletop-rooms-db.test.mjs` e `node scripts/vision-lab/rooms-run.mjs pasta`.

## Auditoria inicial

| Parte | O que já existia | Decisão |
| --- | --- | --- |
| Mapa e câmera | Imagem em DOM, com `transform` de escala e posição em `.tt-world` | Máscara em Canvas 2D e editor em SVG dentro do mesmo elemento. Câmera e zoom valem para tudo sem conta extra |
| Tokens | Posição de 0 a 1, gesto local e gravação ao soltar | Movimento preservado. A visão usa a posição confirmada, nunca a do arrasto |
| Ocultação manual | Áreas cobertas e tokens "só mestre" | Continua por cima. A visão nunca revela algo oculto |
| Cena ativa, painel e combate | Cena única ativa e Painel do Mestre por abas | Sem mudança de regra. A ordem de iniciativa continua mostrando os nomes que já mostrava |
| Imagens | Arquivos privados, cache por versão | Nenhum arquivo novo. Girar ou trocar de modo não baixa imagem |
| Realtime | Canal por cena e RLS por campanha | Canal próprio com duas tabelas. Só avisa que algo mudou ou entrega o aviso ao destinatário |

## Como funciona

- `src/lib/tabletop-vision.js`: geometria em pixels do mapa. O polígono só é recalculado quando o marcador, as paredes ou uma porta mudam. Girar a lanterna só redesenha o recorte.
- `src/components/tabletop/useSceneVision.js`: leitura, canal e proteção. Se a resposta não chegou, é de outra cena ou falhou, a tela fica coberta.
- `src/components/tabletop/TabletopVision.jsx`: máscara, mira, portas, avisos. `VisionEditor.jsx` e `VisionMasterPanel.jsx` só são baixados pelo mestre.
- Token fora da visão nem é montado na tela: não há clique, foco, nome ou imagem dele.
- A direção é gravada uma vez, ao soltar a mira. Nenhuma gravação ou mensagem acontece durante o giro.

### Servidor

A migração `20261224120000_tabletop_vision.sql` cria tabelas com RLS e sem escrita direta. Tudo passa por funções que conferem conta ativa, campanha, papel, cena ativa e dono do token.

- Publicar exige a revisão que o mestre abriu. Se outro publicou antes, a segunda publicação recebe conflito e escolhe qual versão fica.
- Pedido de porta, sinal e ruído levam um identificador. Repetir o mesmo pedido não repete o efeito.
- O servidor refaz a conta da visão para decidir quem recebe um sinal. O remetente também precisa ver o ponto.
- O ruído chega ao jogador com texto e uma de oito direções, ou "bem perto". A origem não é enviada nem guardada no aviso.
- Em Livre, o jogador não recebe paredes, portas nem a informação de que elas existem.

## Limite da máscara local

A máscara protege a **tela**, não os dados. Para desenhar sem esperar o servidor a cada movimento, o navegador do jogador recebe a imagem inteira do mapa, as paredes da cena restrita e a posição dos tokens visíveis para a campanha. Quem abrir as ferramentas do navegador consegue encontrar isso.

**O que for segredo de verdade deve ficar oculto manualmente** (token só do mestre ou área coberta) até a hora de mostrar. O servidor já não envia o token oculto. Outros detalhes:

- Uma porta secreta chega como um trecho comum de parede. O recorte do trecho pode dar uma pista a quem inspecionar os dados.
- Desenhos e réguas de área usam o canal antigo da campanha. Em Claro e Escuro eles ficam debaixo da máscara, mas chegam a todos. O laser fica desligado nesses modos.
- A visão usa o centro do token alvo: um token grande some inteiro quando o centro sai da visão.
- Uma cena duplicada começa em Livre, sem paredes.
- Desenhar paredes novas exige mouse, caneta ou toque. Pelo teclado dá para mover pontos, apagar, desfazer e publicar.
- Quem tem mais de um token na cena enxerga por um de cada vez: o selecionado, ou o primeiro.

## Testes

```bash
node --test tests/tabletop-vision.test.mjs tests/tabletop-vision-db.test.mjs
node scripts/vision-lab/run.mjs pasta-de-saida   # Chrome, um mestre e dois jogadores, tudo em 127.0.0.1
node scripts/vision-lab/bench.mjs
```

A bancada sobe o site compilado, um Postgres em memória com todas as migrações e um Realtime local que respeita a RLS. A cena de teste segue a página 22 do plano: mapa de 1600 x 900, Ana em (1080, 580), Bruno em (689, 685), envelope em (1148, 116) e porta em y 236, de x 1106 a 1149.

| Situação | Resultado |
| --- | --- |
| Porta fechada | Ana e Bruno não veem o envelope, nem na máscara nem na página |
| Mestre aceita o pedido de Ana | Só Ana vê o envelope |
| Ana gira para o balcão | O envelope some da tela de Ana |

As 19 etapas cobrem também: cena antiga em Livre, editor, desfazer e refazer, conflito entre dois mestres, restaurar revisão, sinais, ruído, ocultação manual, *Ver como*, zoom, queda de conexão, troca de cena, pessoa sem token, acesso revogado, celular com toque, modo Claro e mover o token.

### Métricas

Medidas em 19 e 20/12/2026 num Intel Core i5-10300H com 8 GB, Chrome 159 sem janela e rede local (127.0.0.1). O servidor de verdade acrescenta a latência da internet, e um celular real ainda não foi medido.

| Medida | Resultado |
| --- | --- |
| Quadro com a mira parada, 10 s | P95 de 7,0 a 8,2 ms |
| Quadro arrastando o próprio token, 10 s | P95 de 8,1 ms |
| Quadro girando a mira, 10 s | P95 de 7,1 a 8,2 ms. A meta de 60 quadros por segundo pede até 16,7 ms |
| Rede durante o giro | 0 imagens, 1 gravação ao soltar |
| Publicar paredes até os dois jogadores verem | 119 a 466 ms |
| Aceitar a porta até Ana ver o envelope | 85 a 224 ms |
| Volta da conexão, sem F5 | 0,9 s |
| Recalcular a visão com 50, 200 e 800 paredes | P95 de 3, 7 e 65 ms, só quando o marcador ou a porta muda |

Não medido: celular físico, cinco jogadores ao mesmo tempo e o Supabase hospedado.

### Suíte geral

`npm test` tinha dois problemas antes desta entrega. `tests/tabletop-browser.test.mjs` falha igual no código original, no passo do atalho "Visualizar Estação". Os arquivos `private-image-persistence` e `low-egress-phase2-catalog` não encerram o processo sozinhos nesta máquina. Com `node --test --test-force-exit tests/*.test.mjs` a suíte termina, e a única falha restante é a do `tabletop-browser`.

## Impacto de recursos

| Ação | Custo |
| --- | --- |
| Abrir uma cena | 1 leitura e 1 canal. Cerca de 1 KB com 50 paredes e 16 KB com 800 |
| Mover o mapa, girar a mira, testar como jogador | 0 pedidos, 0 gravações, 0 imagens |
| Soltar a mira, ligar ou desligar a luz | 1 gravação. Toques seguidos nos botões viram uma só |
| Publicar, trocar modo, abrir porta | 1 gravação, 1 aviso por pessoa conectada e 1 leitura por pessoa |
| Sinal ou ruído | 1 chamada e 1 aviso só para quem deve receber |
| Reconexão | 1 leitura de conferência |

Nenhum serviço novo, nenhuma cobrança nova e nenhuma dependência nova.

## Publicação (só com autorização do Marcris)

1. Conferir o projeto e o histórico de migrações, fazer `db push --dry-run` e parar se a lista trouxer algo além de `20261224120000` e das pendências já aprovadas. A migração `20261223120000` do mural vem antes e também está pendente.
2. Aplicar a migração. Sem o site novo, ela não muda nada para os jogadores.
3. Não há Edge Function nesta entrega.
4. Publicar o site com `VITE_TABLETOP_VISAO=true` e conferir numa cena preparada antes de usar em sessão.

## Reversão

Do mais leve ao mais pesado:

1. **Uma cena com problema:** Painel do Mestre, *Livre*. Vale na hora, sem publicar nada.
2. **Desligar com segurança:** publicar o site com `VITE_TABLETOP_VISAO=pausado`. Cenas em Claro ou Escuro ficam cobertas, e o mestre pode passá-las para Livre. Não use o valor vazio nem volte ao site antigo com uma cena restrita ativa: o site antigo mostra o mapa inteiro.
3. **Remover do banco:** com todas as cenas ativas em Livre, rodar `supabase/rollbacks/20261224120000_tabletop_vision.sql`. O arquivo se recusa a rodar se houver cena ativa restrita e guarda paredes, revisões e luzes no esquema `vision_backup`.

Fichas, combate, mural, importações e tokens não são alterados por nenhum desses passos.

## P2, para depois

- **Gerador por sala:** desligar a energia de uma sala e deixar só ela em Escuro. Pede áreas com nome dentro da cena.
- **Lanterna deixada no chão:** luz com posição própria, sem token, que qualquer pessoa vê se tiver linha de visão até o trecho iluminado.
- **Memória do terreno:** áreas já vistas em cinza, por pessoa e por cena, sem tokens. Guardar como grade pequena, gravada de tempos em tempos.
- **Segredo garantido pelo servidor:** enviar só os tokens que cada pessoa vê e cortar o mapa em pedaços. Resolve o limite da máscara local, com custo maior de servidor e de tráfego.
- Vidro e grade (bloqueiam o passo, não a visão), paredes que barram movimento, copiar paredes ao duplicar a cena e desenho completo pelo teclado.

## Diferenças em relação ao plano

- A máscara é desenhada em medidas do mapa, e não no tamanho da tela. Assim ela acompanha a câmera sem redesenhar.
- O filtro de tokens usa o centro do token.
- A distância para pedir uma porta é configurável por cena.

## Lanternas no estilo do Tabletop Simulator (22/12/2026)

Feito a partir de um vídeo de referência. Só frontend: nenhuma migração, a regra do servidor não mudou.

| No jogo | No MESA |
| --- | --- |
| A luz nasce na ponta da arma, com a borda arredondada, estourada perto e fraca longe | `beamLevel` em `src/lib/tabletop-lighting.js`: hipérbole que começa na frente da arte e encosta nas bordas do cone da regra, sem passar delas |
| Duas lanternas no mesmo lugar clareiam mais | As luzes se somam antes de virar máscara |
| A peça iluminada faz sombra com o próprio recorte | A arte do token é esticada para longe de cada lanterna, no máximo meio token além do corpo (`SHADOW_LENGTH`). Só tokens já montados na tela fazem sombra |
| O escuro não é preto: dá para ver o chão e os vultos | Penumbra de 7% no que a pessoa tem em linha de visão. Aparecem o mapa e o vulto dos outros **jogadores**. NPC, criatura e objeto fora da luz continuam escondidos |
| A luz é presa na peça: girar a peça gira a luz | A arte do token de jogador gira com a lanterna. A frente é a parte de baixo da imagem; para outra frente, use a alça de girar do token uma vez |
| Q e E giram | Q e E giram 15° no Escuro (a borracha fica só na barra). Roda do mouse, Mirar, setas e ±5° continuam |
| Todos veem giro e movimento na hora | Avisos temporários no canal que já existia, a cada 250 ms, com o desenho deslizando entre eles |

O mestre vê os feixes por cima da cena inteira, um pouco escurecida. O editor de paredes abre sem esse efeito.

Arrastar o token leva a luz junto. Para jogadores ela não atravessa parede nem porta fechada, mas dá para espiar uma esquina antes de soltar, como no jogo.

**Rede.** Durante o gesto: no máximo 4 avisos por segundo, e cada pessoa espaça os seus quando outras também estão girando (`createLiveSender`), para o total não chegar aos 100 por segundo do plano grátis do Supabase. Um aviso conta uma vez para quem envia e uma por pessoa que recebe. Gravações: a mesma de antes, 1 ao soltar.

**Desempenho.** Cada lanterna guarda o próprio desenho e só refaz quando ela ou uma sombra dela muda. Sem placa de vídeo, a definição da máscara cai sozinha até 720 px.

Teste: `node --test tests/tabletop-lighting.test.mjs` e `node scripts/vision-lab/lantern-shots.mjs pasta`.

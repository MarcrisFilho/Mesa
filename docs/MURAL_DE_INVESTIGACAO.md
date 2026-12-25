# Mural de Investigação

Mural colaborativo do caso, em janela própria, para o mestre e os jogadores de uma campanha. Publicado em 18/12/2026, com autorização do Marcris, com a flag `VITE_MURAL_INVESTIGACAO` ligada. Falta homologar com login real.

## Diagnóstico do projeto antes da mudança

| O que existia | O que o mural aproveitou |
| --- | --- |
| Supabase com RLS e funções SQL autoritativas | Mesmo padrão: leitura sob RLS, gravação só por função `security definer` |
| Bucket privado `mesa-images`, leitura decidida por `private.can_read_asset` | Mesmo bucket e mesma regra, com uma política nova para as entregas do mural |
| Fila de limpeza de imagens do Tabletop | Mesma fila; a função agora também respeita imagens em uso no mural |
| `campaign_clues` e `clue_revelations` (pistas simples) | Continuam iguais. O mestre pode trazê-las para o acervo com um botão |
| Realtime por `postgres_changes` no Tabletop | Nada do Tabletop mudou. O mural tem canal próprio |
| Sessão do Supabase no armazenamento do navegador | A janela nova já entra autenticada. Nenhum token passa pela URL |

## Como funciona

### Três camadas de dados

1. **Acervo do mestre** (`case_folders`, `case_documents`, `case_pages`). Só o mestre lê.
2. **Entregas** (`case_deliveries`, `case_delivery_readers`, `case_delivery_pages`). Cópia do que foi escolhido para cada leitor, com título e legenda próprios. Não carrega o identificador do documento nem a quantidade de páginas do original.
3. **Mural** (`case_items`, `case_links`, `case_marks`, `case_comments`). Cartões, fios, marcas e conversas do grupo.

Jogador não tem leitura direta em nenhuma dessas tabelas. Ele lê `case_feed`, que guarda uma linha por pessoa e contém só o que aquela pessoa pode ver. O filtro acontece no banco antes de o Realtime enviar qualquer coisa.

### Gravar e sincronizar

- `case_apply` recebe um lote de operações com um identificador próprio. Repetir o envio não duplica.
- Cada campo alterado informa o valor anterior. Duas pessoas mexendo em campos diferentes do mesmo cartão não se atrapalham. No mesmo campo, a segunda recebe o valor atual e um aviso.
- `case_sync` devolve tudo na abertura e só a diferença depois de uma queda de conexão.
- Presença, seleção, sinal e câmera seguida passam por um canal privado de Broadcast e não são gravados.

### Sigilo

- Revogar apaga a linha do `case_feed` do jogador, retira a imagem da memória do navegador e faz o Storage recusar o arquivo.
- Recorte e tarja geram uma imagem nova, sem os pixels cobertos e sem o texto extraído.
- Importação regrava tudo em WebP no navegador. Metadados e o PDF original não sobem.
- A busca do jogador só procura no que foi entregue a ele.
- "Ver como jogador" pede ao servidor a visão daquela pessoa, em vez de esconder itens na tela.

### Janela

O mural abre numa janela dentro do próprio site, a mesma peça do Painel e da Central do Mestre: arrastar pela barra, puxar qualquer borda, restaurar. Tamanho e posição ficam guardados no navegador. No celular ocupa a tela. O ícone ao lado de "Restaurar" abre o mural em janela separada, para outro monitor.

O conteúdo é a rota do mural num quadro (`src/components/MuralWindow.jsx`), então atalhos e estilos não se misturam com os do Tabletop. Fechar só esconde: o mural segue conectado e recebendo as mudanças até a pessoa sair do Tabletop.

Medido na bancada, comparando com a janela separada: mesmas consultas ao banco na abertura, 0 requisições parado e 141 FPS ao mover a câmera nos dois casos. Reabrir depois de fechar: 0 downloads.

### Pôr na mesa

- O acervo é uma gaveta ao lado do mural. Arrastar um documento para o pano já publica: todos veem, baixam e movem. "Pôr na mesa" faz o mesmo com um clique, e o aviso traz "Desfazer".
- Só muda alguma coisa quem abre "Configurações" no documento: quem vê, se baixa, páginas, título para os jogadores, nota secreta. O que o mestre mudar fica em `case_documents.preset` e vale de novo na próxima vez.
- Página recortada ou com tarja entra no lugar da original. O texto extraído de um PDF só acompanha a imagem se o mestre marcar.
- Nome e tipo saem do nome do arquivo. Nome de câmera ou de aplicativo vira "Foto" ou "Documento".
- Jogador solta a imagem ou o PDF no pano, cola com Ctrl+V ou usa "Arquivo" na barra. `case_upload` grava documento, entrega e cartão de uma vez, aceita só imagem enviada por ele e ainda sem uso, e confere a permissão `upload`, que vem ligada. O mestre encontra tudo em "Dos jogadores". Quem enviou pode apagar, a não ser que o mestre já tenha usado o documento em outro lugar.

### Caderno

É uma nota com `data.folded`: no pano aparece a capa com o título; o clique abre a página grande. Não mudou nada no banco. O texto faz parte do cartão, então só fica escondido da vista, não de quem pode ver o cartão.

## Decisões e bibliotecas

| Decisão | Motivo |
| --- | --- |
| `@xyflow/react` 13.1 (MIT) para câmera, seleção e toque | Cartões continuam sendo HTML, com foco de teclado e leitor de tela. O crédito "React Flow" fica visível |
| `pdfjs-dist` 6.5 (Apache-2.0), carregado só ao importar PDF | O peso (1,27 MB de worker) não chega ao jogador |
| Fonte Caveat (SIL OFL 1.1), hospedada no projeto | Anotações à mão, sem servidor externo |
| Fios em SVG próprio | Cor, tipo, curva, rótulo e alfinete seguem o conceito do PDF |
| Texturas geradas no navegador e convertidas em imagem uma vez | Sem download, e o ruído não é recalculado a cada quadro |
| Sem biblioteca de CRDT | Cartões e fios são registros pequenos; comparar por campo resolve com o banco que já existe |
| Nenhum serviço pago | Supabase e Vercel que o MESA já usa |

Só para teste: `playwright-core`, `axe-core`, `ws`.

Skills usadas no desenvolvimento: `caveman`, `supabase-postgres-best-practices`, `frontend-design`.

## O que foi implementado

- Botão no Tabletop para mestre e jogadores, janela dentro do site com tamanho ajustável e opção de janela separada, com alternativa em aba quando o navegador bloqueia.
- Superfície com arrastar, girar, redimensionar, agrupar por área, alinhar, distribuir, desfazer, refazer, minimapa, lugares salvos e lista.
- Fotografia, jornal, carta, relatório, mapa, bilhete, nota, pergunta, hipótese, texto, formas e linha do tempo.
- Fios com tipo, cor, rótulo, curva e responsável.
- Acervo com pastas, etiquetas, filtros, importação de imagem e PDF, texto escrito, versões, recorte e tarja.
- Entrega por arrasto, já liberada para todos, com ajuste de leitores e páginas e recolhimento.
- Imagens e documentos enviados pelos jogadores.
- Caderno que abre grande ao clicar.
- Papéis, formas, símbolos, arquivo, barbante e sinal saem da barra arrastando, com mouse ou toque.
- Seleção por área que pega o papel ao encostar. Região só entra quando fica inteira dentro.
- Leitor com zoom, giro, tela cheia, busca, transcrição, marcas, comentários e recorte que vira evidência ligada à origem.
- Comparação lado a lado, com fio ou hipótese a partir de dois trechos.
- Aba "Mural e pistas" na Central do Mestre.
- Celular: lista, leitor e toque. Preferências de animação, textura e som (som começa desligado).

### Pendente ou fora desta entrega

- Jogador com o mural fechado não recebe aviso de pista nova.
- Áudio e vídeo entram como capa e transcrição, sem tocar o arquivo.
- Não há como reordenar páginas depois de criadas.
- O PDF original não é guardado, só as páginas convertidas.
- Um trecho ligado por fio aponta para o cartão inteiro no mural.
- "Permitir baixar" esconde o botão. Quem pode ver a imagem sempre consegue copiá-la da tela.
- Miniaturas são baixadas de novo a cada abertura, porque o projeto não guarda imagem privada em disco sem revalidar.

## Testes executados

Tudo local, com dados inventados e PostgreSQL em memória. Nenhum acesso ao Supabase do projeto.

| Verificação | Resultado |
| --- | --- |
| `tests/case-mural-sql.test.mjs` | 8 de 8: permissões, sigilo, envio dos jogadores, conflitos, idempotência, limpeza e reversão |
| `tests/mural-domain.test.mjs` | 10 de 10 |
| `node scripts/mural-lab/run.mjs` | 35 de 35, em Chrome real com 1 mestre e 4 jogadores |
| `npm run build` com a flag ligada e desligada | Concluído |
| `npm run lint` | 0 erros, 51 avisos |
| `npm test`, na primeira publicação do mural | 563 testes: 558 passaram, 5 falharam (abaixo) |

Das 5 falhas do `npm test`, uma era do mural (`mural-domain`) e foi corrigida; o arquivo passou sozinho depois. As outras quatro estão em dois arquivos e **se repetem na `main` sem o mural**, em cópia separada do commit `8c2de15`:

- `tests/tabletop-browser.test.mjs` (as 2 resoluções e o teste que as contém): "Estação para o mestre não ficou disponível".
- `tests/private-image-persistence.test.mjs`: os 9 testes passam, mas o processo não termina sozinho e precisou ser encerrado.

A bateria completa não foi repetida depois da correção.

### Multiplayer, em números

- 120 entregas simultâneas entre 5 pessoas: metade em até 57 ms, 95% em até 80 ms.
- 18 tentativas de um jogador acessar pista secreta, mais um canal de outra campanha: todas negadas.
- Queda de internet: convergiu em 2,1 s, sem F5 e sem duplicar.
- Troca de cena com o mural aberto: nenhuma consulta extra no mural.
- 10 edições no mural: nenhuma requisição do Tabletop.

### O que não foi testado

- Supabase real: latência da internet, limites do Realtime e políticas do canal privado em produção.
- Celular físico. O celular foi emulado, com processador quatro vezes mais lento.
- Safari e Firefox.
- Rolagem de dados e combate com o mural aberto: as Edge Functions não rodam na bancada. A evidência é indireta: o Tabletop não fez requisições e os testes dessas funções continuam passando.

## Desempenho medido

Chrome 159 sem janela visível, Intel UHD Graphics, cinco pessoas na mesma máquina. Rodada final com a máquina livre.

| Medida | Meta | 100 cartões, 150 fios | 500 cartões, 750 fios |
| --- | --- | ---: | ---: |
| Resposta local, 95% | < 100 ms | 17,6 ms | 13,1 ms |
| Resposta local com 5 janelas na mesma máquina, 95% | | 156 ms | 125 ms |
| Alteração chegar aos outros, 95% | < 500 ms | 98 ms | 291 ms |
| Mover a câmera com tudo na tela | 60 FPS | 112 | **27** |
| Zoom | 60 FPS | 81 | 75 |
| Mover a câmera de perto | 60 FPS | 113 | **29** |
| Arrastar cartão | 60 FPS | 131 | 97 |
| Celular emulado | ≥ 30 FPS | 64 | 36 |
| Abertura | | 1,5 a 2,3 s | 2,0 a 3,8 s |
| Memória após 25 leituras a mais | estável | 13,9 → 14,1 MB | 32,4 → 32,5 MB |

Com 500 cartões, mover a câmera **não atinge 60 FPS** nesta placa integrada. A latência remota é da bancada, sem internet no meio.

## Consumo de dados

### Medido na bancada

Corpos HTTP sem compressão. Uma pessoa, primeira abertura sem cache.

| Ação | 100 cartões | 500 cartões |
| --- | ---: | ---: |
| Primeira abertura, jogador | 4 HTTP, 843 kB | 11 HTTP, 4,19 MB |
| Parte do estado do mural (`case_sync`) | 109 kB | 530 kB |
| Parado por 15 s | 0 HTTP | 0 HTTP |
| Uma edição | 1 HTTP, 210 B enviados e 426 B recebidos | igual |
| A mesma edição para as 5 pessoas | 5 mensagens, 5,1 kB no total | igual |
| Reconectar | 1 HTTP, 429 B | igual |
| Recarregar | 845 kB | 4,19 MB |

Miniaturas de 320 para 256 px baixaram a primeira abertura com 100 cartões de 1,35 MB para 0,84 MB.

### Estimado, não medido

Sessão de 4 horas, 5 pessoas, 100 cartões, 300 edições, uma abertura por pessoa:

- aberturas: 5 × 0,85 MB ≈ 4,2 MB
- edições: 300 × (0,4 + 5,1 kB) ≈ 1,7 MB
- conexão parada: ≈ 1 MB
- total ≈ **7 MB**, fora as páginas abertas no leitor, que dependem do tamanho de cada imagem

É uma conta sobre os números da bancada. O consumo cobrado só aparece no painel do Supabase.

**Impacto de recursos:** com a flag desligada, zero requisições novas. Com ela ligada, o custo só existe para quem abre o mural.

## Homologação

1. Na pasta do projeto, rode `node scripts/mural-lab/run.mjs saida` para repetir as 31 verificações. `node scripts/mural-lab/stress.mjs 100 150` mede desempenho e `node scripts/mural-lab/shots.mjs saida` gera as imagens.
2. Depois de publicar, use `mestre.claude` e `jogador.claude` em uma campanha de teste:
   - abrir o mural pelo Tabletop nas duas contas;
   - importar um PDF, entregar uma página e conferir que só ela aparece;
   - ligar duas pistas e ver o fio na outra conta sem F5;
   - revogar e conferir que some;
   - trocar de cena, rolar dados e conferir que nada mudou no Tabletop;
   - abrir em um celular de verdade.
3. Olhe o consumo no painel do Supabase antes e depois.

## Publicação manual

Publicado em 18/12/2026: a migração entrou no projeto `vksrkkaeeeadhvikohyl` (o dry run listou só ela) e o site é o deploy `mesa-q9eyzut58`, do commit `78c30ae`. O deploy anterior, para voltar atrás, é `mesa-ernantefo`. Conferido depois: domínio oficial no deploy novo, rota e arquivos do mural respondendo, RLS ligada nas 13 tabelas e acesso anônimo negado. O roteiro abaixo fica como referência.

No mesmo dia, a janela dentro do site foi publicada no deploy `mesa-qlrewepfj`, do commit `26a9b69`, sem mudança no banco. O deploy anterior é `mesa-q9eyzut58`.

Em 20/12/2026, o acervo por arrasto, o envio dos jogadores e o caderno foram publicados: migração `20261223120000` aplicada e deploy `mesa-feje4jql9`, do commit `279b097`. O deploy anterior é `mesa-qlrewepfj`.

**Só com autorização.** Ordem: banco primeiro, site depois. O site atual funciona com o banco novo.

1. Faça backup do banco e anote o deploy que está no ar.
2. Siga a [conferência do README](../README.md#publicação-de-migrações-supabase):

   ```powershell
   npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
   npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
   ```

   A lista deve trazer só `20261222120000_case_mural.sql`. Se vier outra, pare.
3. Rode o mesmo `db push` sem `--dry-run`.
4. No painel da Vercel, crie `VITE_MURAL_INVESTIGACAO=true` em Production. Para publicar escondido, deixe `false`.
5. Publique a partir da `main` local e confira se o domínio oficial aponta para o deploy novo. Se não, use `vercel promote`.

Nenhuma Edge Function muda.

O envio dos jogadores depende de `20261223120000_case_mural_uploads.sql`. Aplique a migração antes do site: o site antigo funciona com o banco novo, mas o novo não funciona com o banco antigo.

### Voltar atrás

- **Esconder sem perder nada:** `VITE_MURAL_INVESTIGACAO=false` e novo deploy. É o caminho recomendado.
- **Só o envio dos jogadores:** publique o site anterior e rode `supabase/rollbacks/20261223120000_case_mural_uploads.sql`. Os documentos já enviados ficam no acervo, sem o nome de quem enviou.
- **Remover do banco:** rode antes o rollback acima. Publique o site sem o mural e rode `supabase/rollbacks/20261222120000_case_mural.sql`. Apaga acervo, entregas e mural sem volta. Pistas antigas não são tocadas. Depois, registre a versão como revertida no histórico. O teste automatizado confirma que funções, tabelas e políticas voltam a ser idênticas às anteriores.

## Arquivos

- **Banco:** `supabase/migrations/20261222120000_case_mural.sql`, `20261223120000_case_mural_uploads.sql` e os rollbacks de mesmo nome.
- **Módulo:** `src/mural/`, `src/pages/MuralPage.jsx`, `src/components/MuralButton.jsx`, `src/components/mural-button.css`, `src/lib/mural-window.js`, `src/domain/mural-geometry.js`, `src/domain/mural-state.js`, `src/domain/mural-documents.js`.
- **Fonte:** `public/assets/fonts/caveat-600-latin-v1.woff2`.
- **Bancada:** `scripts/mural-lab/`.
- **Testes:** `tests/case-mural-sql.test.mjs`, `tests/mural-domain.test.mjs`.
- **Alterados:** `src/App.jsx` (rota), `src/pages/TabletopPage.jsx` (botão), `src/pages/CampaignPage.jsx` (aba), `vercel.json` (cache do worker `.mjs`), `.env.example`, `package.json`, `tests/helpers/mesa-database.mjs`, `tests/migration25-chain.test.mjs`.

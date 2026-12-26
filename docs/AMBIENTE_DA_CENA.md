# Ambiente da cena

O mestre escolhe o período (Original, Dia, Entardecer, Noite) e o clima (Limpo, Chuva, Neblina, em três intensidades) da cena no Tabletop. É só aparência: não muda visão, luz, regras nem fichas. Fica atrás de `VITE_AMBIENTE_CENA`.

## Como usar

- Botão no canto superior direito do mapa, só para o mestre. Ele fica por baixo do combate aberto e some no editor de paredes.
- As escolhas são prévia no aparelho do mestre. Esc, fechar ou clicar fora cancela. **Restaurar** prepara Original + Limpo. **Aplicar à cena** publica para todos.
- Em **Efeitos neste aparelho** (no painel do mestre, ou na aba Mapa do jogador), cada pessoa escolhe Automático, Econômico ou Sem animação.

## Como funciona

- `tabletop_scene_environment` guarda uma linha por cena: período, clima, intensidade e revisão. Cena sem linha fica com a arte original.
- Lê quem pode ver a cena. Grava só o mestre da campanha, por `save_tabletop_scene_environment`, com a revisão lida. Revisão velha devolve conflito: o painel avisa, guarda o rascunho e não sobrescreve.
- Falha de rede ao aplicar não repete a gravação sozinha. A leitura tenta mais duas vezes (2 s e 8 s).
- O canal que já existe para a cena (`mesa-tabletop-*`) escuta a tabela. O evento traz a linha inteira, já filtrada pela RLS, e a tela a usa sem consultar de novo. Entrada tardia, reconexão, troca de cena e **Atualizar cena** leem a linha uma vez.
- Cor e neblina são camadas paradas logo acima da arte e abaixo de tokens, máscara de visão e áreas ocultas. No Escuro a cor é mais fraca, para a lanterna continuar quente.
- A chuva é desenhada em cada aparelho, num canvas só, do tamanho da área visível do mapa e sem receber clique. Automático: 24 quadros por segundo, até 240 gotas e 950 mil pixels. Econômico: 12, 100 e 400 mil. O Automático se reduz sozinho se o desenho pesar.
- A chuva para em aba oculta, com movimento reduzido no sistema e em Sem animação. Se o canvas falhar, fica só a cor.

## Ativação (só com autorização do Marcris)

1. Fazer cópia do banco e o dry run. A lista deve trazer só `20261231120000_tabletop_scene_environment`.
2. Aplicar a migração. O site atual continua funcionando com ela.
3. Na Vercel, definir `VITE_AMBIENTE_CENA` com o id de uma campanha de teste e publicar o site.
4. Conferir com um mestre e um jogador. Depois trocar para `true` e publicar de novo.

A migração vem sempre antes da flag: ligado sem a tabela, o canal da cena escutaria algo que não existe. Não há Edge Function.

## Reversão

1. Esvaziar `VITE_AMBIENTE_CENA` e publicar (ou promover o deploy anterior). Isso basta: o mapa volta à arte original e a tabela fica parada, sem custo.
2. Só para remover do banco, rodar `supabase/rollbacks/20261231120000_tabletop_scene_environment.sql`. Ele guarda uma cópia em `scene_environment_backup`.

## Medições (26/12/2026)

Chrome sem janela, 1440 × 900, arrastando um token o tempo todo. Mesma máquina e mesma bancada; o "antes" é o código das Salas sem o recurso. Cada célula é a média de três rodadas; o pior intervalo é o maior das três.

| Condição | Versão | Quadros/s | p95 entre quadros | Quadros acima de 33 ms | Processador ocupado | Desenho da chuva p95 | Imagens e leituras |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Livre, máquina normal, 3 × 60 s | Antes (código sem o recurso) | 60,0 | 16,7 ms | 0 | 10,8% | — | 0 |
| Livre, máquina normal, 3 × 60 s | Depois, Original + Limpo | 60,0 | 16,8 ms | 0 | 12,0% | — | 0 |
| Livre, máquina normal, 3 × 60 s | Depois, com Noite + Chuva forte | 60,0 | 16,8 ms | 0 | 15,2% | 0,1 ms | 0 |
| Livre, processador 6× mais lento, 3 × 20 s | Antes (código sem o recurso) | 60,0 | 16,7 ms | 0 | 30,8% | — | 0 |
| Livre, processador 6× mais lento, 3 × 20 s | Depois, Original + Limpo | 60,0 | 16,7 ms | 0 | 30,5% | — | 0 |
| Livre, processador 6× mais lento, 3 × 20 s | Depois, com Noite + Chuva forte | 60,0 | 16,8 ms | 0 | 56,1% | 1,1 ms | 0 |
| Escuro, processador 6× mais lento, 3 × 20 s | Antes (código sem o recurso) | 60,0 | 16,8 ms | 1 | 59,2% | — | 0 |
| Escuro, processador 6× mais lento, 3 × 20 s | Depois, Original + Limpo | 59,9 | 16,8 ms | 1 | 59,3% | — | 0 |
| Escuro, processador 6× mais lento, 3 × 20 s | Depois, com Noite + Chuva forte | 59,9 | 16,7 ms | 0 | 75,8% | 1,2 ms | 0 |

Metas do pacote: p95 no máximo 10% maior, desenho da chuva até 2 ms, nenhuma imagem baixada. As três foram cumpridas. O custo aparece no processador: com chuva, um aparelho lento trabalha bem mais, e é para isso que servem Econômico e Sem animação.

## Impacto de recursos

Abrir o Tabletop: uma leitura de uma linha. Aplicar: uma gravação e um aviso de poucas centenas de bytes por pessoa conectada. Prévia, chuva e troca de qualidade: zero. Nenhuma imagem, token, parede ou sala é lida de novo. Sem novo canal, serviço ou dependência.

## Limites

- Na lista de cenas, na janela de controle fora do mapa e na demonstração o ambiente não aparece.
- Cena duplicada começa em Original.
- O MESA não tem grade separada: a grade faz parte da arte, então recebe a cor junto.
- O mestre pode salvar o ambiente de uma cena em preparação; os jogadores só o recebem quando ela é ativada.
- "Dois mestres" são duas sessões do dono: a campanha só tem um mestre com escrita.

## Testes pendentes

- Aparelhos reais: um celular Android simples, um iPhone e um notebook fraco. A bancada usa Chrome sem janela e sem placa de vídeo.
- Realtime e RLS do Supabase real. A bancada roda as migrações num Postgres local e simula o canal.
- Os mapas reais da campanha, para julgar as cores a olho.
- Uma sessão longa, com o grupo conectado.

## Validar

`npm run -s test:foco -- scene-ambience`, `node scripts/vision-lab/ambience-run.mjs` (18 cenários da matriz) e `node scripts/vision-lab/ambience-bench.mjs saida.json --casos=sem,limpo,chuva --luz=dark --cpu=6`.

# Modo presencial

A TV mostra aos jogadores só o que o mestre publica. O notebook continua sendo a mesa privada, e a ficha ganha um modo para o celular deitado. A TV fica atrás de `VITE_MODO_PRESENCIAL`; a ficha deitada não tem flag nem depende do banco.

## Como usar

**Mestre e TV**

1. Ligue a TV como segundo monitor, em modo **estender** (não duplicar).
2. No Tabletop, clique em **TV** e em **Iniciar sessão e abrir a tela**. Na Central, a entrada é **Tela dos jogadores (TV)**.
3. Arraste a janela nova para a TV e clique em **Tela cheia** (ou F11). Ela começa em espera: nada vai ao ar sozinho.
4. Em **Preparar**, escolha a cena, ajuste o enquadramento e clique em **Publicar esta cena**. O painel passa para **O que os jogadores veem**: ali a roda do mouse, a barra e o arrasto movem a TV na hora. **Preencher** tira as faixas pretas.
5. **Ao vivo** ligado: tokens, portas e luz da cena no ar passam direto. Desligado: a TV congela e só muda em **Publicar mudanças**.
6. **Tela preta** cobre tudo na hora; **Retomar** volta. **Encerrar** devolve todas as telas ao neutro.

Se o navegador bloquear a janela, o painel mostra o aviso e um link para abrir a tela numa aba.

**Celular do jogador:** abra a ficha, toque em **Modo horizontal** e vire o aparelho. O botão de celular em pé, na faixa do topo, desliga o modo. A escolha fica só naquele aparelho.

## Como funciona

- `campaign_presentations` guarda uma linha por campanha: cena no ar, câmera, ao vivo ou congelada, tela preta, HUD, revisão e validade de 12 horas. A tabela não é lida direto.
- `read_presentation` monta no banco a projeção do que pode ser visto. O que é secreto não sai do servidor: token oculto, nome escondido, anotação, ficha, inimigo desconhecido e rolagem privada não existem na resposta.
- `campaign_presentation_signals` só avisa que há revisão nova. A tela lê de novo, junta rajadas numa leitura e descarta revisão menor. Conferência de segurança a cada 60 s.
- Todo comando confere o mestre e a revisão. Comando velho, de outra janela, é recusado e o painel se acerta.
- A cena nova é montada fora da vista e entra pronta. Tela preta e fim são imediatos.
- Sem rede, a última imagem fica e a tela volta sozinha. Vencida a sessão ou retirado o acesso, ela some.
- O zoom do mestre chega à TV durante o gesto pelo canal da sessão (`mesa-tv-*`, só números); o banco guarda onde ele parou.
- No Escuro, com Ao vivo ligado, a TV escuta o canal que já leva o giro das lanternas ao mestre (`mesa-visao-luz-*`). Só a direção de quem já está na projeção; tokens que a luz revela aparecem quando o jogador solta. Congelada, ela não gira.
- PV, SAN e PE ficam num painel pequeno, no canto de baixo à esquerda. As três barras vêm ligadas; desligar uma fica valendo.
- A prévia do mestre usa o mesmo componente e a mesma projeção da TV, no tamanho real da tela conectada.

## Limites

- A TV é uma janela na conta do mestre, no computador dele. Não há conta própria de TV: não abra o MESA do mestre num aparelho deixado com outras pessoas.
- Em Claro e Escuro, os segmentos de parede vão para o navegador da TV, sem nome, sem identificação e sem dizer o que é porta: ela precisa deles para calcular a sombra. O interior de sala escondida não vai.
- O arquivo inteiro do mapa chega ao navegador da TV; as áreas cobertas são pintadas por cima. O mesmo já acontece com os jogadores.
- Desenhos, laser e ping do mapa não aparecem na TV.
- Na vez de um inimigo oculto, a TV mostra a rodada e nenhum nome.

## Ativação (só com autorização do Marcris)

1. Cópia do banco e dry run. A lista deve trazer só `20270102120000_campaign_presentation`.
2. Aplicar a migração. O site atual continua funcionando com ela.
3. Na Vercel, definir `VITE_MODO_PRESENCIAL` (`true`, ou o id de uma campanha de teste) e publicar o site.
4. Conferir com o mestre e a TV de verdade.

A migração vem sempre antes da flag. Não há Edge Function.

## Reversão

1. Esvaziar `VITE_MODO_PRESENCIAL` e publicar, ou promover o deploy anterior. Isso basta.
2. Só para remover do banco, rodar `supabase/rollbacks/20270102120000_campaign_presentation.sql`. Saem a sessão da TV e os gatilhos dela; fichas, cenas e combate não mudam.

## Impacto de recursos

Sem sessão aberta, nenhum canal nem leitura nova para os jogadores. Com sessão, um canal de avisos para a TV e outro para o painel do mestre, e um terceiro, comum, para a TV confirmar que está em dia (a cada 20 s). Na bancada, o roteiro inteiro fez cerca de 40 leituras da projeção, a maior com 1,4 KB. No Escuro, cada leitura vem com outra, pequena, para saber se a TV está congelada. O giro da lanterna e o zoom não leem nem gravam nada durante o gesto. O mapa é baixado uma vez e fica no cache.

## Matriz de validação (26/12/2026)

Bancadas: Chrome, servidor local com as migrações reais, contas fictícias. Banco: `presentation-db`. Navegador: `presentation-run.mjs` (TV, 16 de 16) e `wide-sheet-run.mjs` (ficha, 10 de 10).

| Cenário | Resultado | Evidência |
| --- | --- | --- |
| Abrir a TV em outra janela e navegar sem afetá-la | PASS | TV 1 e 3: nenhum pedido novo da TV |
| Cena A no ar enquanto B é preparada; publicar troca tudo junto | PASS | TV 7 |
| Prévia igual à saída; pan e zoom privados não mudam a TV | PASS | TV 3, 7 e 8; mesmo componente e projeção |
| Token oculto fora da tela e da rede | PASS | TV 2, 4 e 15; banco |
| Áreas ocultas, salas fechadas e notas não vazam | PASS, com o limite das paredes acima | TV 9 e 15; banco |
| PV público, turnos e rolagem pública, sem ficha secreta | PASS | TV 11; banco |
| Lanterna do jogador girando na TV antes de soltar; congelada não gira | PASS | TV 9b |
| Zoom do mestre na TV durante o gesto | PASS | TV 8 |
| Tela preta, retomar e encerrar, também com leitura atrasada | PASS | TV 6 e 14 |
| Sessão vencida ou acesso retirado | PASS | testes de `presentation` e banco |
| Jogador não publica; pessoa de outra campanha não lê | PASS | TV 12; banco (42501) |
| Queda e volta da conexão sem F5 | PASS | TV 10 |
| Mensagens fora de ordem e em rajada | PASS | testes de `presentation` |
| Várias janelas e comando velho | PASS | TV 10, 13 e 14 |
| Ficha deitada em 667x375, 740x360, 844x390 e 932x430; em pé 390x844 | PASS (simulado no Chrome com toque) | ficha 1 a 3 |
| Rolagem, PV, giro sem perder texto, teclado | PASS (teclado simulado pela altura) | ficha 4, 5, 6 e 10 |
| Computador sem mudança na ficha | PASS | ficha 9; bancada de layout 79 de 79 |
| Regressão geral | PASS | 766 testes, lint, build, salas 11 de 11 |
| Tamanho das respostas, frequência e laços de leitura | PASS | TV 15 |
| Ficha deitada aberta dentro da janela do Painel do Mestre | NÃO EXECUTADO | |
| TV ou monitor estendido de verdade | NÃO EXECUTADO | passo físico |
| iPhone e Android de verdade, com áreas seguras e teclado do sistema | NÃO EXECUTADO | passo físico |
| Site publicado com o banco de produção | NÃO EXECUTADO | depende de autorização |

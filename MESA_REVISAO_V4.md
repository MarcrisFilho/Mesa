# MESA · Revisão V4

2026-12-20. Feito sobre o commit `62f84dc` (mesma versão da produção).

## O que mudou

| Área | Mudança | Arquivos |
| --- | --- | --- |
| Personagens | Lista estreita e pasta única saíram. Agora é uma grade de pastas (base `pasta-capa-v4.webp`), uma por ficha: 1 coluna no celular, 2 no tablet, 3 em 1366/1440 e 4 em 1920. Retrato, nome, classe, NEX e afinidade (só se registrada) impressos na capa. Sem foto: iniciais. Clique ou Enter abre a ficha. Voltar devolve filtros, rolagem e foco | `src/components/library/CharacterShelf.jsx`, `shelf-state.js`, `src/brand/screens/library.css` |
| Retrato da Helena | A lista usava `compact` (só cache): retrato sem miniatura não aparecia antes de abrir a ficha. Agora usa o mesmo vínculo da ficha (`persistentMedia` portrait, mesmo cache) e carrega sozinho. Troca de retrato chega pelo Realtime já existente, sem F5. Pedido antigo nunca pinta outro rosto (identidade por asset) | `CharacterShelf.jsx`, `src/pages/Dashboard.jsx` |
| Campanhas | Fim da inicial gigante. Enquanto a arte chega, ou se não houver capa, aparece uma capa editorial com o nome. Pôster inteiro (`contain`) sobre a própria arte desfocada. Uma campanha: abertura com título, sistema, papel, sinopse, status e ações. Várias: coleção em grade. Jogador sem campanha: uma linha discreta e o botão de entrar | `src/components/library/CampaignShelf.jsx`, `library.css` |
| Central do Mestre | Menu lateral em grupos (Sessão, Acervo, Campanha) e seletor de seção no celular. Rotas `?aba=` e Alt+número mantidos. Visão geral: cena ativa com imagem, o que os jogadores veem, Abrir tabletop e Trocar cena; sem cena ativa, Escolher cena. Atalhos de preparo, investigação e convite/NPC/criatura/anotações preservados. Capa da campanha agora em Configurações. Combate explica o próximo passo. Mural e pistas separa o mural do acervo privado, miniaturas maiores e botões “Pôr na mesa / Recolher / Ver no mural / Editar” | `src/pages/CampaignPage.jsx`, `src/brand/screens/campaign.css`, `src/mural/Archive.jsx`, `src/mural/drawer.css` |
| Painel da Central dentro do Tabletop | Mantido com as abas antigas | — |
| Leitor de documentos | Giro livre 0°–360° (controle de 1°, leitura do ângulo, ±90°, teclas R, Shift+R, `[` `]`). Zoom por botões, roda (no texto só com Ctrl), pinça e porcentagem visível. Arraste desloca a imagem (toque curto continua abrindo marcas). Ajustar reenquadra a caixa girada sem zerar o ângulo; Restaurar volta a 0°, inteira e centralizada. A vista não sai do quadro (rolagem limitada). Nada vai ao banco nem ao Realtime; fechar descarta. Marcas funcionam em qualquer ângulo | `src/mural/Reader.jsx`, `src/mural/PageView.jsx`, `src/mural/mural.css` |
| Ficha | Oito abas em faixa angular (paralelogramo de 13°, só no fundo), ativa na cor do elemento, 44 px de altura, rolagem local que mantém a ativa visível | `src/brand/screens/sheet.css`, `src/components/character/CharacterSheet.jsx` |
| Fonte | Barlow Condensed Bold (SIL OFL, licença em `public/assets/fonts/BARLOW-OFL.txt`) para as identificações | `src/brand/fonts.css`, `tokens.css` |

## Decisões

- Pasta em 2D com a imagem renderizada. O GLB ficou de fora: o prompt permite e a 2D é mais leve e legível.
- Não existe campo de apelido ou nome completo na ficha; a capa mostra só o nome, sem duplicar.
- O acervo da Central não ganhou leitor próprio: o leitor atual depende de o documento estar na mesa. Abrir e analisar continua pelo mural.

## Testes

- `npm run lint`: 0 erros, 51 avisos (mesmo número de antes).
- `npm run build`: ok.
- `node --test --test-force-exit tests/*.test.mjs`: 608 de 611. As 3 falhas são o teste antigo do Tabletop em Chromium (1366, 1920 e o grupo), já registradas no relatório do redesign.
- `node scripts/redesign-lab/v4.mjs`: 12 checagens no navegador (22 pastas sem clique, dados na capa, filtro, Enter abre, 8 abas com 44 px, filtro e foco ao voltar, sem rolagem lateral em 360 px, capa editorial, rota direta da Central, seletor no celular).
- `scripts/mural-lab/run.mjs` (etapas 1 a 13): 13 de 13. A etapa 13 agora gira o documento para 37°, aproxima, ajusta sem perder o ângulo e restaura (`output/v4/mural/08b-leitor-37graus.png`).
- Capturas antes e depois em `output/v4/antes` e `output/v4/depois` (360, 768, 1366, 1440, 1920).

## Impacto de recursos

Nenhuma consulta, canal ou função nova. A lista de cenas da visão geral pede dois campos a mais (`cover_asset_id`, `visibility`). Retratos sem miniatura agora carregam na lista (uma URL assinada por retrato, reaproveitada pela ficha). Arquivos estáticos novos: pasta de 34 kB e fonte de 29 kB.

## Não testado

Contas reais, celular físico, leitor de tela, rede lenta real, duas janelas simultâneas. O leitor foi testado só com documentos fictícios da bancada do mural.

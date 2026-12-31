# Tabletop, cenas e combate

`src/pages/TabletopPage.jsx` junta tudo num componente só, com mais de 3.800 linhas. Use o índice: `npm run -s outline -- src/pages/TabletopPage.jsx <termo>`.

## Onde mexer

| Para mudar | Vá em |
| --- | --- |
| Arrastar, girar e redimensionar token | `src/components/tabletop/useTokenGestures.js` (`commit` grava ao soltar), `src/lib/tabletop-token-motion.js` |
| Deslize do token movido por outra pessoa | `slideTime` em `src/lib/tabletop-token-motion.js` |
| Desenho do mapa e dos tokens | `src/components/tabletop/TabletopWorld.jsx` |
| Quem pode mover | `canMove` e `blockMove` em `TabletopPage.jsx`; a regra final é do banco |
| Adicionar, copiar, apagar, ordenar token | `addToken`, `pasteToken`, `deleteToken`, `orderTokens` em `TabletopPage.jsx`; `src/lib/tabletop-token-copy.js`, `tabletop-layers.js` |
| Tela do celular (botões nos cantos, menu, lanterna no polegar, tela cheia) | `src/components/tabletop/HandheldControls.jsx`, `useHandheld.js` (quando vale) e `handheld.css`; tudo sob a classe `is-handheld` |
| Zoom e câmera | `src/components/tabletop/useTabletopCamera.js`, `src/lib/tabletop-camera.js` |
| Régua, ping, laser, desenho, área | `src/components/tabletop/TabletopTools.jsx`, `TabletopMarks.jsx`, `src/lib/tabletop-marks.js` |
| Áreas ocultas à mão | `src/components/tabletop/TabletopFog.jsx`, `src/lib/tabletop-fog.js` |
| Paredes, portas, lanterna, salas | `docs/TABLETOP_VISAO.md`, seções "Como funciona" e "Salas" |
| Calendário da campanha (data e hora da história) | `src/components/tabletop/CampaignClock.jsx`, contas em `src/domain/campaign-clock.js`, gravação em `src/lib/campaign-clock.js` |
| Ambiente da cena (período, chuva, neblina) | tela em `src/components/tabletop/SceneAmbience.jsx` e `useSceneAmbience.js`, estado e gravação em `src/lib/scene-ambience.js`, chuva em `src/lib/rain-engine.js`; decisões e reversão em `docs/AMBIENTE_DA_CENA.md` |
| Tela dos jogadores na TV | controle em `src/components/presentation/PresentationControl.jsx`, tela em `PublicScreen.jsx` e `PublicStage.jsx`, rota em `src/pages/TvPage.jsx`, leitura e comandos em `src/lib/presentation.js`; decisões e reversão em `docs/MODO_PRESENCIAL.md` |
| Atalhos do topo (só ícones) | `header.tt-header.is-compact` em `TabletopPage.jsx`, estilo em `tabletop-tools.css`. O de batalha abre o acompanhamento (`battleOpen`) ou, sem combate, "Na mesa" |
| Fichas da mesa no combate | `src/components/encounters/TableBoard.jsx` (cartões e lista de arrastar), `HealthControl.jsx` e `useHealth.js` (vida), regras puras em `src/lib/table-board.js`. Token com ficha aparece sozinho; token independente fica de fora. Cada vida usa o mesmo gravador da ficha aberta (`sheet-writer-options.js`, `creature-writer-options.js`): nunca grave por outro caminho. Criatura em combate iniciado usa a vida do participante, não a da ficha |
| Mesma criatura várias vezes na cena | O banco aceita um token por ficha em cada cena. Da segunda em diante, `addToken` chama `pasteToken(..., true)`: ficha copiada com vida cheia, marcada em `modules.creature_copy_v1` e na mesma pasta. Cópia fora do mapa e sem edição é reaproveitada. Regras em `src/lib/creature-copies.js` |
| Pastas nas listas de adicionar | `src/components/tabletop/SheetFolders.jsx`, usado no Painel do Mestre e em "Colocar na mesa" |
| Pegar e arrastar token | `src/components/tabletop/useTokenCarry.js`, com mouse, caneta e toque; `dropToken` em `TabletopPage.jsx` grava em fila. O botão de espadas do token chama `openTokenInCombat` |
| Painel do Mestre | abas em `masterSections` (`TabletopPage.jsx`), na coluna lateral (`rail` em `MasterWindow.jsx`) e nas teclas 1 a 5. Personagens é `TabletopMasterPanel.jsx`: estreito mostra lista ou detalhe; largo, os dois. Cenas só troca de cena; visão, portas, áreas ocultas e notas ficam em Mapa |
| Busca rápida do mestre (Ctrl+K) | `src/components/tabletop/MasterFinder.jsx`; ordem e filtro em `src/lib/master-finder.js`; ferramentas em `finderActions` (`TabletopPage.jsx`) |

## Cenas

- Uma cena ativa por campanha. `activate` chama a função `activate_tabletop_scene`; o jogador só lê a ativa.
- Sincronização: `subscribeSceneChanges` e `createSceneNoticeQueue` em `src/lib/tabletop-scene-sync.js` recebem o aviso; `load` e `refreshScene` em `TabletopPage.jsx` consultam de novo. `createSceneRequestGate` descarta resposta velha.
- Fora do mapa: `src/components/scenes/SceneDirector.jsx` (aba Cenas) e `SceneWindow.jsx` (janela de controle). Pastas em `src/lib/tabletop-folders.js`.

## Combate e iniciativa

- No mapa: `src/components/encounters/TabletopEncounter.jsx`, com a carga e o canal em `useTabletopEncounter.js`. Na Central e na aba Combate do Painel do Mestre: `EncounterPlanner.jsx` (equipes e arraste) e `EncounterCatalog.jsx` (fichas nas pastas de NPCs e de criaturas; regras em `src/lib/encounter-catalog.js`).
- Iniciativa: a tela é `EncounterInitiatives.jsx`; a ordem, `orderInitiatives` em `src/lib/encounters.js`; a gravação, `save_encounter_initiatives_v2`; o turno, `advance_tabletop_encounter_turn`. A rolagem inicial fica em `supabase/functions/dice-roll/start-encounter.js`.
- Painel do combate: a coluna da iniciativa é `EncounterTurnOrder.jsx`, os cartões são `EncounterTeams` em `EncounterUI.jsx` (também usados na consulta da Central) e o CSS é `encounter-track.css`. O servidor só manda iniciativa e turno ao mestre.
- Toda chamada passa por `encounterRpc`.

## O que preservar

- Coordenadas de 0 a 1 sobre o mapa. Gesto é local; só o fim grava, com revisão. Conflito devolve o token ao lugar do servidor.
- Nada de animação contínua nem de estado React a cada quadro de arrasto: o mapa tem de continuar fluido.
- Falha, dúvida ou cena trocada na visão: a tela do jogador fica **coberta**. A visão nunca revela o que foi oculto à mão.
- Token só do mestre nem chega ao navegador do jogador.
- Trocar token, luz ou vida não baixa o mapa de novo.
- O ambiente da cena é só enfeite: fica logo acima da arte e abaixo de tokens, máscara e áreas ocultas, não recebe clique e, se falhar, some sem parar a mesa. A cor é mais fraca em `.tt-world.is-dark`, para a lanterna continuar quente.
- A demonstração (`src/demo/modules/TabletopModule.jsx`) usa os mesmos componentes: confira quando mudar propriedades deles.

## Celular

- `useHandheld` decide pela tela. O cabeçalho `.tt-header` vira o menu, o do site some e a lanterna usa `LanternStick` no lugar de `LanternPanel`.
- Dois dedos dão zoom em qualquer tela de toque (`useTabletopCamera`). O segundo dedo cancela o gesto do primeiro, com um `pointercancel`: camada nova que captura toque precisa tratar esse evento.
- O iPhone não tem tela cheia para sites. Lá o botão explica o ícone da Tela de Início (`FullscreenGuide`), que abre sem a barra do navegador por causa das metas em `index.html`.

## Validar

`npm run -s test:foco -- tabletop` (ou `encounter`). Calendário: `node scripts/vision-lab/clock-run.mjs`. Ambiente: `node scripts/vision-lab/ambience-run.mjs`. Combate: `node scripts/vision-lab/combat-run.mjs [pasta]`. Fichas da mesa, vida e arraste: `node scripts/vision-lab/tokens-combat-run.mjs [pasta]`. Painel do Mestre e busca: `node scripts/vision-lab/master-panel-run.mjs [pasta]`. Celular: `node scripts/vision-lab/handheld-run.mjs [pasta]`. No navegador, `scripts/vision-lab` com mestre e jogador; confira também o mapa sem visão (modo Livre) e 360 px.

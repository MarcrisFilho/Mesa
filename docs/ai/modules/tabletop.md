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
| Zoom e câmera | `src/components/tabletop/useTabletopCamera.js`, `src/lib/tabletop-camera.js` |
| Régua, ping, laser, desenho, área | `src/components/tabletop/TabletopTools.jsx`, `TabletopMarks.jsx`, `src/lib/tabletop-marks.js` |
| Áreas ocultas à mão | `src/components/tabletop/TabletopFog.jsx`, `src/lib/tabletop-fog.js` |
| Paredes, portas, lanterna, salas | `docs/TABLETOP_VISAO.md`, seções "Como funciona" e "Salas" |
| Calendário da campanha (data e hora da história) | `src/components/tabletop/CampaignClock.jsx`, contas em `src/domain/campaign-clock.js`, gravação em `src/lib/campaign-clock.js` |
| Painel do Mestre | `src/components/tabletop/TabletopMasterPanel.jsx`, janela em `MasterWindow.jsx` |

## Cenas

- Uma cena ativa por campanha. `activate` chama a função `activate_tabletop_scene`; o jogador só lê a ativa.
- Sincronização: `subscribeSceneChanges` e `createSceneNoticeQueue` em `src/lib/tabletop-scene-sync.js` recebem o aviso; `load` e `refreshScene` em `TabletopPage.jsx` consultam de novo. `createSceneRequestGate` descarta resposta velha.
- Fora do mapa: `src/components/scenes/SceneDirector.jsx` (aba Cenas) e `SceneWindow.jsx` (janela de controle). Pastas em `src/lib/tabletop-folders.js`.

## Combate e iniciativa

- No mapa: `src/components/encounters/TabletopEncounter.jsx`, com a carga e o canal em `useTabletopEncounter.js`. Na Central: `EncounterPlanner.jsx`.
- Iniciativa: a tela é `EncounterInitiatives.jsx`; a ordem, `orderInitiatives` em `src/lib/encounters.js`; a gravação, `save_encounter_initiatives_v2`; o turno, `advance_tabletop_encounter_turn`. A rolagem inicial fica em `supabase/functions/dice-roll/start-encounter.js`.
- Toda chamada passa por `encounterRpc`.

## O que preservar

- Coordenadas de 0 a 1 sobre o mapa. Gesto é local; só o fim grava, com revisão. Conflito devolve o token ao lugar do servidor.
- Nada de animação contínua nem de estado React a cada quadro de arrasto: o mapa tem de continuar fluido.
- Falha, dúvida ou cena trocada na visão: a tela do jogador fica **coberta**. A visão nunca revela o que foi oculto à mão.
- Token só do mestre nem chega ao navegador do jogador.
- Trocar token, luz ou vida não baixa o mapa de novo.
- A demonstração (`src/demo/modules/TabletopModule.jsx`) usa os mesmos componentes: confira quando mudar propriedades deles.

## Validar

`npm run -s test:foco -- tabletop` (ou `encounter`). Calendário: `node scripts/vision-lab/clock-run.mjs`. No navegador, `scripts/vision-lab` com mestre e jogador; confira também o mapa sem visão (modo Livre) e 360 px.

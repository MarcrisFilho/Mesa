# Mapa do projeto

Onde fica cada coisa. Procure aqui pelo assunto e depois busque o símbolo no arquivo. Caminhos sem prefixo são de `src/`. Rotas em `App.jsx`.

## Telas e áreas

| Assunto | Tela ou entrada | Componentes | Regras e rede | CSS | Testes (`tests/`) | Doc |
| --- | --- | --- | --- | --- | --- | --- |
| Login, troca e recuperação de senha, contas | `pages/AuthPage`, `PasswordPage`, `AccountsPage` | `context/AuthContext` | `lib/managed-account-check`, `lib/recovery-password`, Edge `private-auth` | `brand/screens/login.css`, `pages/accounts.css` | `private-auth*`, `managed-account-check` | `docs/AUTH_PRIVADA.md` |
| Início (pastas de personagens e campanhas) | `pages/Dashboard` | `components/library`, `components/folder3d` | `lib/mesa-queries` (`library`) | `brand/screens/library.css`, `components/folder3d/folder-stage.css` | `redesign-folder`, `character-card-tint` | `docs/redesign/RELATORIO.md` |
| Ficha de personagem | `pages/CharacterPage` → `components/character/CharacterSheet` | `components/character` | `domain/rules`, `lib/sheet-write-coordinator`, Edge `dice-roll` e `game-action` | ver `modules/design-system.md` | `character-*`, `sheet-*`, `free-sheet-editing-db` | `modules/character-sheet.md` |
| Criação de personagem | `components/character/CharacterCreator` | `EvolutionPicker`, `OfficialOriginPicker` | `domain/character-creation` | `components/character/character-creator.css` | `character-sheet`, `foundation` | |
| Central do Mestre, campanha | `pages/CampaignPage` (abas por `?aba=`) | `pages/campaign`, `components/npcs`, `scenes`, `creatures`, `encounters` | `lib/mesa-queries`, `lib/campaign-character-links` | `pages/campaign-center.css`, `brand/screens/campaign.css` | `master-center-db`, `campaign-*` | |
| Cenas fora do mapa | `components/scenes/SceneDirector`, `SceneWindow` | `components/tabletop/SceneCards` | `lib/scene-director`, `lib/tabletop-folders` | `components/scenes/*.css` | `scene-director`, `scene-notes`, `tabletop-scenes-db` | `modules/tabletop.md` |
| Tabletop (mapa, tokens, ferramentas) | `pages/TabletopPage` | `components/tabletop` | `lib/tabletop-*` | `pages/tabletop.css`, `brand/screens/tabletop.css`, `components/tabletop/*.css` | `tabletop-*` | `modules/tabletop.md` |
| Visão, paredes, portas, lanternas, salas | `components/tabletop/TabletopVision`, `VisionEditor` | `useSceneVision` | `lib/tabletop-vision*`, `tabletop-lighting`, `tabletop-rooms` | `components/tabletop/tabletop-vision.css`, `tabletop-rooms.css` | `tabletop-vision*`, `tabletop-lighting`, `tabletop-rooms*` | `docs/TABLETOP_VISAO.md` |
| Ambiente da cena (período e clima) | `components/tabletop/SceneAmbience` | `useSceneAmbience` | `lib/scene-ambience`, `lib/rain-engine` | `components/tabletop/scene-ambience.css` | `scene-ambience`, `scene-ambience-db` | `docs/AMBIENTE_DA_CENA.md` |
| Modo presencial (TV dos jogadores) | `pages/TvPage`, `components/presentation` | `usePresentation` | `lib/presentation` | `components/presentation/*.css` | `presentation`, `presentation-db` | `docs/MODO_PRESENCIAL.md` |
| Combate e iniciativa | `components/encounters/TabletopEncounter` (no mapa), `EncounterPlanner` (Central) | `EncounterInitiatives`, `EncounterUI`, `useTabletopEncounter` | `lib/encounters`, Edge `tabletop-combat` e `dice-roll` | `components/encounters/encounters.css` | `encounter-*`, `tabletop-combat` | `modules/tabletop.md` |
| Mural de investigação | `pages/MuralPage` → `mural/MuralApp`; janela em `components/MuralWindow` | `mural` | `mural/store` (gravar e sincronizar), `mural/channel` (presença), `mural/publish`, `domain/mural-*` | `mural/mural.css`, `drawer.css`, `tools.css` | `case-mural-sql`, `mural-*` | `docs/MURAL_DE_INVESTIGACAO.md` |
| Homebrew (antes "Criações") | `pages/CreationsPage` | `components/creations` | `domain/creations`, `lib/creation-repository` | `pages/CreationsPage.css`, `brand/screens/creations.css` | `creations`, `homebrew` | `docs/CRIACOES_ETAPA_04.md` |
| Importar Homebrew por JSON (`mesa-homebrew`) | `components/creations/HomebrewImport` | | `domain/homebrew-import` (valida), `lib/creation-repository` (grava) | `homebrew-import.css` | `homebrew-import` | `public/docs/mesa-homebrew-json.pdf` |
| Importar NPCs e criaturas (`mesa-campanha`) | `components/npcs/CampaignImport` | | `domain/campaign-import*`, `lib/campaign-import-repository` | `campaign-import.css` | `campaign-import*` | `docs/IMPORTADOR_CAMPANHA_V2.md` |
| NPCs e pastas | `components/npcs/CampaignCast` | `FullNpcPanel`, `NarrativeNpcPanel`, `NpcFolders` | `lib/npc-folders` | `components/npcs/*.css` | `npc-folders`, `narrative-npc-*` | |
| Criaturas | `components/creatures/CreatureRoster`, `CreatureSheet`, `CreatureWizard` | `CreatureStatBlock` | `domain/rules/creature-sheet`, `creature-profile` | `components/creatures/*.css`, `brand/screens/creature.css` | `creature-*` | |
| Demonstração sem cadastro | `demo/DemoApp` | `demo` | `demo/client` (Supabase de mentira) | `demo/demo.css` | `demo-case` | `docs/demo/CONTROLES.md` |

## Regras do jogo (`domain/rules`)

| Assunto | Arquivo |
| --- | --- |
| Atributos, defesa, PV, PE, SAN, carga | `character-calculations`, `resource-bar`, `inventory-overview` |
| Valores digitados por cima do cálculo | `sheet-overrides` |
| Perícias e testes | `skill-roll`, `test-profile`, `attack-skills` |
| Ataques, crítico e dano | `combat-attacks` |
| Dados e expressões | `domain/dice/engine` |
| Prévia da rolagem, sem sortear | `domain/rules/roll-plan`, `domain/dice/tray` |
| Efeitos passivos | `domain/effects/engine`, `domain/effects/sources`, `official-*-effects`, `passive-compatibility` |
| Modificações e maldições | `equipment-customization`, `equipment-effects`, `mesa_modificacoes_maldicoes.json` |
| Itens, habilidades, origens, rituais oficiais | `official-item`, `official-ability`, `official-origin`, `official-ritual`, `ritual-rolls` |
| Evolução (NEX) e sobrevivente | `nex-advancement`, `progression*`, `survivor-*` |

`domain/contracts.js` define os documentos aceitos no banco; uma parte é copiada para SQL por `scripts/sync-contracts.mjs`.

## Peças compartilhadas

| Assunto | Arquivo |
| --- | --- |
| Consultas e campos lidos | `lib/mesa-queries` |
| Chaves, tempos e limpeza do cache | `lib/query-cache` |
| Autosave da ficha, revisão e conflito | `lib/sheet-write-coordinator`, `lib/session-sheet-writers` |
| Layout da ficha por usuário | `domain/sheet-layout`, `lib/sheet-layout-preferences`, `components/character/layout` |
| Bandeja de dados 3D | `lib/dice-tray` (estados), `lib/roll-transport`, `components/dice-tray` (painel, cena, física), `domain/dice/gesture` |
| Sons e volumes do aparelho | `lib/sounds` (toca), `lib/sound-synth` (calcula as amostras, sem arquivos), `lib/sound-settings`, `components/SoundSettings` (engrenagem do topo) |
| O que comemora numa rolagem (crítico, 20 natural) | `domain/dice/highlight` |
| Histórico e visibilidade de rolagens | `lib/roll-history`, `lib/use-dice-visibility` |
| Imagem privada: exibir | `components/PrivateImage`, `lib/private-image-cache`, `-memory`, `-persistence`, `-policy` |
| Imagem: recortar, comprimir, enviar | `components/ImageUploadEditor`, `lib/image-processing`, `image-profiles`, `image-upload` |
| Tokens da ficha | `components/character/TokenPanel`, `lib/character-token-variants`, Edge `character-token-image` |
| Moldura, modal, botões | `components/Shell`, `components/UI`, `components/glass/Glass` |

## Fora de `src/`

- `supabase/migrations`: histórico SQL em ordem. A definição válida de uma função é a **última** que a recria: `git grep -il "function public.nome" -- supabase/migrations | tail -1`.
- `supabase/rollbacks`, `supabase/functions` (`index.ts` é a casca, `handler.js` tem a lógica).
- `scripts/*-lab`: bancadas locais no navegador. `scripts/ai`: índice de arquivo e testes de foco.
- Só histórico: `docs/arquivo`, `docs/*_ETAPA_*`, `docs/RELATORIO_*`, `docs/AUDITORIA_*`, `docs/superpowers`, `MESA_*.md`.

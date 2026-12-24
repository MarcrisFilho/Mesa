# Ficha de personagem

`src/components/character/CharacterSheet.jsx` monta as abas e guarda o estado. As regras são funções puras em `src/domain/rules` (tabela em `docs/ai/PROJECT_MAP.md`). NPC completo e criatura reaproveitam partes: `src/components/npcs/FullNpcPanel.jsx`, `src/components/creatures/CreatureSheet.jsx`.

## Onde mexer

| Para mudar | Arquivo em `src/components/character` |
| --- | --- |
| Identidade, origem, configurações | `IdentityPanel.jsx`, `OriginEditor.jsx` |
| Barras de PV, PE, SAN | `ResourceTracker.jsx` |
| Atributos (roda) e vantagem | `CharacterSheet.jsx` (`renderRoll`, `rollAttribute`) |
| Perícias | `SkillsTable.jsx` |
| Ataques | `CombatPanel.jsx` |
| Defesa e resistências | `DefensePanel.jsx` |
| Inventário, habilidades, rituais, catálogos | `ContentPanel.jsx`, `Official*Catalog.jsx`, `RitualCard.jsx` |
| Modificações e maldições | `EquipmentCustomization.jsx` |
| Evolução | `NexEvolutionModal.jsx`, `SurvivorEvolutionModal.jsx` |
| Dados avulsos e cartão do resultado | `DicePanel.jsx`, `RollFeedback.jsx` |
| Tokens da ficha | `TokenPanel.jsx`, `CharacterTokenVariants.jsx` |
| Layout da ficha (galeria, editor, janela do Tabletop) | `layout/` e `src/domain/sheet-layout` |

## Layout da ficha

Ligado por `VITE_LAYOUT_FICHA=true`. Sem preferência salva, a ficha original é montada pelo mesmo caminho de antes.

- `src/domain/sheet-layout`: funções puras. `blocks.js` é o registro dos blocos (ID estável, título, mínimo), `presets.js` os quatro modelos, `grid.js` mover, empurrar, juntar e separar, `document.js` formato, variantes por largura e layout ativo.
- `CharacterSheet.jsx` monta cada bloco uma vez em `renderBlock`. `SheetLayoutView.jsx` guarda cada um num elemento fixo e só o troca de lugar, por isso rascunho, filtro e inscrição sobrevivem a mudança de aba, largura e edição.
- Seção nova na ficha: acrescente o ID em `BLOCKS` e o caso em `renderBlock`. Ela aparece como bloco novo na biblioteca de quem já tem layout salvo.
- O layout guarda só IDs e posições. Nada de texto da ficha, imagem ou regra.
- Durante a edição o conteúdo dos blocos fica inerte: nenhum clique chega aos controles do jogo.

## Fluxo

1. Edição muda o rascunho; o autosave passa por `src/lib/sheet-write-coordinator.js`, que junta campos, confere revisão e resolve conflito.
2. Valor mostrado = cálculo (`character-calculations.js`) + efeitos (`src/domain/effects`) + valor digitado por cima (`sheet-overrides.js`), que vence.
3. Rolagem: a tela pede a `dice-roll`; o servidor relê a ficha, sorteia e grava. A tela nunca envia o resultado.
4. Item, habilidade ou ritual do catálogo entra na ficha como cópia (`snapshot`). Mudar o catálogo não muda fichas existentes.

## O que preservar

- Fichas antigas e campos desconhecidos: `adaptSheet` e `prepareSheetSave` em `src/domain/character-sheet.js` guardam o legado. Não descarte campo que você não conhece.
- As Edge Functions importam regras de `src/domain`: mudança ali pode exigir publicar a função junto.
- Regra do livro vira **aviso**, não bloqueio: a edição é livre.
- Ficha original e cópia de campanha são registros diferentes; o vínculo está em `src/lib/campaign-character-links.js`.

## Validar

`npm run -s test:foco -- <regra>`; visual em `npm run preview:ficha` ou `scripts/redesign-lab`; layout em `node scripts/layout-lab/run.mjs`. CSS: `docs/ai/modules/design-system.md`.

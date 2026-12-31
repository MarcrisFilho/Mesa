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
| Dados avulsos e aviso do resultado | `DicePanel.jsx`, `RollFeedback.jsx` |
| Bandeja de dados | `useSheetDice.js` (liga a ficha) e `src/components/dice-tray` |
| Tokens da ficha | `TokenPanel.jsx`, `CharacterTokenVariants.jsx` |
| Layout da ficha (galeria, editor, janela do Tabletop) | `layout/` e `src/domain/sheet-layout` |
| Ficha no celular deitado | `WideSheet.jsx`, `useWideSheet.js`, `wide-sheet.css`; abas em `WIDE_TABS` e `renderWideTab` de `CharacterSheet.jsx`. Preferência só no aparelho |

## Layout da ficha

Ligado por `VITE_LAYOUT_FICHA=true`. Sem preferência salva, a ficha original é montada pelo mesmo caminho de antes.

- `src/domain/sheet-layout`: funções puras. `blocks.js` é o registro dos blocos (ID estável, título, mínimo), `presets.js` os quatro modelos, `grid.js` mover, empurrar, juntar e separar, `document.js` formato, variantes por largura e layout ativo.
- `CharacterSheet.jsx` monta cada bloco uma vez em `renderBlock`. `SheetLayoutView.jsx` guarda cada um num elemento fixo e só o troca de lugar, por isso rascunho, filtro e inscrição sobrevivem a mudança de aba, largura e edição.
- Seção nova na ficha: acrescente o ID em `BLOCKS` e o caso em `renderBlock`. Ela aparece como bloco novo na biblioteca de quem já tem layout salvo.
- O layout guarda só IDs e posições. Nada de texto da ficha, imagem ou regra.
- Durante a edição o conteúdo dos blocos fica inerte: nenhum clique chega aos controles do jogo.

## Bandeja de dados

Uma por sessão, montada em `App.jsx` por `DiceTrayProvider`. `VITE_BANDEJA_3D=false` volta à rolagem direta. A demonstração e a iniciativa não a usam.

- **Preparar não tem efeito.** `roll-plan.js` monta os dados com as mesmas funções da `dice-roll`; `tests/roll-plan.test.mjs` compara as duas. Regra nova de teste ou dano entra nas duas pontas.
- `lib/dice-tray.js` guarda os estados (fechada, vazia, pronta, na mão, enviada, em movimento, resultado) e é a única porta de envio: um `command_id` por lançamento, repetido em caso de dúvida, de reconexão ou de F5 (`sessionStorage`).
- O pedido leva `expected_dice`, a assinatura do que o jogador viu. Se a ficha mudou, a função responde 409 `dice_changed` sem sortear nem gastar, e a bandeja refaz a prévia.
- **O valor é do servidor.** `dice-physics.js` calcula a queda antes; `dice-geometry.js` gira a malha por uma simetria do sólido para que a face oficial termine em cima. Sem resposta, os dados ficam no ar com "Aguardando resultado".
- **Ataque em dois lançamentos.** `attackPlan` devolve o acerto e, em `follow`, os dados do dano comum e do crítico. O segundo pedido é `damage`, com `critical_attack_roll_id` se foi crítico. O servidor exige a mesma revisão da ficha: se ela mudou, a bandeja oferece os mesmos dados como soma livre. Ataque pago continua um pedido só (`include_damage`); a bandeja guarda o dano gravado e o mostra no segundo gesto. `Critical.jsx` é a animação. A rolagem direta (bandeja desligada) segue com acerto e dano juntos.
- **Ameaças:** `useCreatureDice.js` liga a ficha da criatura à mesma bandeja, na ficha e no painel de combate. As contas ficam em `domain/rules/creature-rolls.js`, usadas também pela `dice-roll`. O texto do crítico ("19/x2") é lido por `creatureCritical`; em branco vale 20/x2. O crítico multiplica os dados, não o valor fixo. Rolagem de ameaça é sempre só do mestre.
- **20 natural:** `domain/dice/highlight.js` decide a comemoração. Vale o d20 mantido que deu 20, fora de dano; se também for crítico, só o crítico aparece. O som das batidas segue os `hits` da física; no visual leve é um chocalho pronto.
- Nome da perícia abre os dados; o grau abre `GradeMenu.jsx` (popover nativo).
- `three` e `cannon-es` só são baixados quando a bandeja abre. O laço de desenho para em repouso. `LightStage.jsx` é o visual leve: movimento reduzido, aparelho fraco, sem WebGL ou escolha do jogador.
- **Cor dos dados:** `dice-colors.js` segue o tema da ficha (elemento a partir do NEX 50%, classe antes, vermelho sem ficha). O dano usa o mesmo tom, mais escuro. Mudou `--acc` em `brand/screens/sheet.css`, mude lá também.
- A camada da bandeja fica dentro do `<dialog>` aberto por cima e retém clique, roda e teclado, para o mapa não receber o gesto.

## Fluxo

1. Edição muda o rascunho; o autosave passa por `src/lib/sheet-write-coordinator.js`, que junta campos, confere revisão e resolve conflito.
2. Valor mostrado = cálculo (`character-calculations.js`) + efeitos (`src/domain/effects`) + valor digitado por cima (`sheet-overrides.js`), que vence.
3. Rolagem: a ação põe os dados na bandeja; só o lançamento do jogador pede a `dice-roll`. O servidor relê a ficha, sorteia e grava. A tela nunca envia o resultado.
4. Item, habilidade ou ritual do catálogo entra na ficha como cópia (`snapshot`). Mudar o catálogo não muda fichas existentes.

## O que preservar

- Fichas antigas e campos desconhecidos: `adaptSheet` e `prepareSheetSave` em `src/domain/character-sheet.js` guardam o legado. Não descarte campo que você não conhece.
- As Edge Functions importam regras de `src/domain`: mudança ali pode exigir publicar a função junto.
- Regra do livro vira **aviso**, não bloqueio: a edição é livre.
- Ficha original e cópia de campanha são registros diferentes; o vínculo está em `src/lib/campaign-character-links.js`.

## Validar

`npm run -s test:foco -- <regra>`; visual em `npm run preview:ficha` ou `scripts/redesign-lab`; layout em `node scripts/layout-lab/run.mjs`. CSS: `docs/ai/modules/design-system.md`.

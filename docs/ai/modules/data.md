# Dados, rede, tempo real e login

Regras de publicação e migração: `AGENTS.md`. Política de consumo: `docs/performance/MESA_LOW_EGRESS.md` (regras E01 a E32); limites por ação: `docs/performance/NETWORK_BUDGETS.md`; antes de entregar: `docs/performance/OPTIMIZATION_CHECKLIST.md`.

## Fluxo

- **Ler:** tela → consulta de `src/lib/mesa-queries.js` → `guardedQuery`/`fetchCached` de `src/lib/query-cache.js`. As chaves (`cacheKey`) levam a identidade (`scope`); trocar de conta limpa tudo. Não refaz consulta ao focar a janela.
- **Gravar a ficha:** sempre pelo `src/lib/sheet-write-coordinator.js`, um escritor por ficha, com revisão e conflito. Não grave `sheet_data` direto.
- **Gravar o resto:** função SQL por `rpc` com revisão (`p_revision`), ou `saveTabletopRow` para linhas do Tabletop.
- **Imagem privada:** exibir com `src/components/PrivateImage.jsx`; enviar com `src/lib/image-upload.js`. Bytes em cache nunca provam autorização.

## Tempo real

Evento de `postgres_changes` é **aviso**, não dado: quem recebe consulta de novo a linha autorizada, ou compara a revisão. Arrasto e mira ficam locais e gravam ao soltar.

| Canal | Onde | Para quê |
| --- | --- | --- |
| `mesa-sheet-*` | `src/components/character/CharacterSheet.jsx` | ficha aberta |
| `mesa-campaign-*` | `src/pages/CampaignPage.jsx` | Central |
| `mesa-library-*` | `src/pages/Dashboard.jsx` | listas do início |
| `mesa-dice-*` | `src/lib/roll-history.js` | rolagens |
| `mesa-scenes-*` | `src/lib/tabletop-scene-sync.js` | cena ativa, vínculos, fichas originais, calendário da campanha |
| `mesa-tabletop-*`, `mesa-team-*` | `src/pages/TabletopPage.jsx` | tokens e ambiente da cena, equipe |
| `mesa-presencial-*`, `mesa-tv-*` | `src/lib/presentation.js` | aviso de revisão da TV; confirmação das telas e zoom do mestre durante o gesto (Broadcast, nada gravado). A TV também escuta `mesa-visao-luz-*` (`useLiveLanterns.js`) |
| `mesa-visao-*` | `src/components/tabletop/useSceneVision.js` | paredes, portas, avisos |
| `mesa-visao-luz-*`, `mesa-tt-sinais-*` | `useSceneVision.js`, `src/components/tabletop/TabletopTools.jsx` | Broadcast: luz, ping, desenho (nada gravado) |
| `mesa-encounter-*` | `src/components/encounters/useTabletopEncounter.js` | combate |
| `mesa-appearance-*` | `src/lib/character-token-variants.js` | aparência dos tokens |
| `case-feed:*` e canal privado | `src/mural/store.js`, `src/mural/channel.js` | mural |

Todo canal novo precisa de limpeza ao sair da tela, filtro e motivo. Reuse um existente se der.

## Banco

- A definição que vale é a última migração que recria a função. Copie o corpo dela ao alterar.
- Toda tabela tem RLS. Escrita sensível: função `security definer` com `search_path` vazio, que confere conta ativa, campanha, papel, dono e revisão.
- Migração nova: arquivo com data maior que a última, rollback em `supabase/rollbacks`, entrada em `tests/helpers/mesa-database.mjs`, teste `*-db` com **acesso negado** para jogador, outro mestre e anônimo.

- `sheet_layout_preferences`: layouts da ficha, um documento por usuário e ficha. Só o dono da preferência lê ou grava, nem o mestre vê. Vínculo vivo usa a chave da ficha pessoal; cópia de campanha tem a própria. Grava por `save_sheet_layout_preferences` com revisão.
- `campaign_npc_folders` e `campaign_npc_folder_items`: pastas do mestre para NPCs com ficha (`full`), sem ficha (`narrative`) e criaturas (`creature`). Só o mestre da campanha lê e grava; mover não muda a ficha. Tela: `src/components/npcs/NpcFolders.jsx`, com `useNpcFolders.js`. As de criaturas ficam atrás de `VITE_PASTAS_CRIATURAS`; a migração vem antes da flag.
- `campaign_clocks`: data e hora da história, uma linha por campanha, sem fuso. Mestre e jogadores leem; só o mestre grava, por `save_campaign_clock` com revisão. Atrás de `VITE_CALENDARIO_CAMPANHA`: o canal de cenas escuta a tabela, então a migração vem antes de ligar a flag.
- `tabletop_scene_environment`: período e clima, uma linha pequena por cena; sem linha, a cena fica original. Lê quem pode ver a cena; só o mestre da campanha grava, por `save_tabletop_scene_environment` com revisão. Exceção à regra do aviso: o evento já traz a linha inteira, filtrada pela RLS, e a tela a usa sem consultar de novo (revisão menor é descartada). Atrás de `VITE_AMBIENTE_CENA`: o canal da cena escuta a tabela, então a migração vem antes de ligar a flag.
- `campaign_presentations`: sessão da TV, uma linha por campanha. Ninguém lê a tabela direto: o mestre da campanha usa `read_presentation` (o que a TV recebe) e `read_presentation_control`, e grava pelas funções `*_presentation` com revisão. `campaign_presentation_signals` só avisa que há revisão nova. Dado novo na TV entra na projeção do banco, nunca por consulta da tela. Atrás de `VITE_MODO_PRESENCIAL`, a migração vem antes da flag.

## Edge Functions (`supabase/functions`)

| Função | Faz |
| --- | --- |
| `dice-roll` | rolagens; a sorte e o resultado são do servidor. Repetir o `command_id` devolve o que já foi gravado |
| `game-action` | ações pagas da ficha (recursos, equipamento) |
| `tabletop-combat` | ações de combate no mapa |
| `character-progression` | evolução NEX e sobrevivente |
| `character-token-image` | arquivos de token |
| `campaign-deletion` | exclusão definitiva de campanha |
| `private-auth` | contas, troca e recuperação de senha |

## Login

Contas criadas pela administração, sem cadastro público. Papéis: `admin`, `master`, `player`. O estado fica em `src/context/AuthContext.jsx`; a permissão real é a do banco. Detalhes em `docs/AUTH_PRIVADA.md`.

## Cuidado

- Quem lançou só vê a rolagem no histórico depois que os dados param: `holdRoll` e `releaseRoll` em `lib/roll-history.js`. Os outros aparelhos recebem na hora.
- Rolagem do mestre é sempre oculta para jogadores.
- Segredos (notas do mestre, `entity_secrets`, acervo do mural) ficam em tabela separada, nunca em coluna que o jogador lê.

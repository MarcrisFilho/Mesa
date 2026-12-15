# Criaturas e migration 25

`20261125120000_campaign_entities.sql` ainda não foi aplicada remotamente. Ela valida o módulo `creature_v1` quando presente, preserva fichas antigas sem esse módulo e mantém a cópia transacional e idempotente de NPCs com ficha. A política RLS existente continua limitando a edição de criaturas ao mestre da campanha.

Ao abrir uma criatura anterior ao módulo, o editor reutiliza as referências de retrato e token já salvas em `mesa_editor_v1` e `token_state_v1`. A atualização mantém os demais campos da ficha e não altera arquivos de Storage.

As perícias da ameaça guardam quantidade fixa de dados, faces, bônus, modificador, atributo vinculado e dados extras separadamente. O mestre escolhe o vínculo com AGI, FOR, INT, PRE ou VIG. Ao mudar o atributo, a quantidade derivada muda imediatamente na ficha e é recalculada pela Edge Function `dice-roll` com base nos dados persistidos; a rolagem seleciona o maior dado do conjunto. O cliente não envia total nem bônus calculado. Com atributo não configurado ou conjunto inválido, a rolagem é recusada.

**Limite da automação:** o projeto não contém uma tabela oficial de ameaças que determine, para cada perícia, o atributo e uma quantidade universal de dados extras. O MESA não preenche esses valores por suposição. Configure o atributo e os dados extras da criatura conforme a fonte usada na mesa. Imunidades, vulnerabilidades e crítico textual são registrados, sem aplicar efeitos automáticos não confirmados. Rolagens de dano permanecem manuais; não há ataque direcionado nem dano automático entre tokens.

Publicação manual, após conferir as migrações anteriores: aplicar a migration 25, publicar a Edge Function `dice-roll` atualizada e então publicar o frontend. A validação local usa PGlite e testes de handler; requer homologação com conta de mestre, Storage e Supabase hospedado.

## Assistente de criação (aba Criaturas)

A aba Criaturas da Central do Mestre usa o assistente `CreatureWizard` em oito etapas (identidade, atributos, defesas, deslocamento, perícias, ataques, poderes e ficha pronta). Ele grava dois módulos:

- `creature_v1`: o mesmo contrato validado pela migration 25 (nenhuma chave nova). Perícias básicas já vêm ligadas a PRE, AGI e VIG e podem ser trocadas; atributo 0 vira 1d20 fixo.
- `creature_profile_v1`: elementos principal e secundário, elemento e tipo de dano de cada ataque (pelo `id` do ataque), poderes, presença perturbadora e as listas de imunidades, vulnerabilidades e sentidos. O gatilho do banco preserva esse módulo sem validá-lo, porque a ficha da criatura não tem `schema_version`.

Nenhuma migração nem Edge Function nova é necessária. A lista em cartões lê só caminhos curtos de `sheet_data` (tipo, VD, PV, Defesa e elementos), sem baixar a ficha inteira. Rolagens continuam pela Edge Function `dice-roll`; dano de ataques, poderes e presença usa a rolagem manual já existente.

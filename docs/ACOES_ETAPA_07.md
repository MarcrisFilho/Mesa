# Etapa 07 — ações de jogo e barras de recursos

> Etapa 10: a migração incremental `20261110120000_resource_integrity.sql` preserva reduções graduais quando o atual está acima do máximo efetivo. A interface agora confirma o valor exato antes de enviar uma ação e bloqueia novos cliques enquanto a anterior está pendente. A descrição histórica abaixo corresponde à entrega original da Etapa 07. A exceção de valor negativo continua fora da RPC, mesmo quando a ficha permite valor negativo em edições manuais.

Estado em 06/11/2026: implementação local **parcial**, sem migração remota ou deploy. A Etapa 06 também continua pendente de implantação: `20261106120000_dice_roll_history.sql` e `dice-roll`. A nova dependência desta etapa é `20261107120000_game_resource_actions.sql` e `game-action`. Não reaplicar 001–004 nem alterar a migration 06 já preparada.

## Entregue localmente

- PV, PE e SAN têm barras horizontais com ícones, valores, cores funcionais, preenchimento limitado a 0–100%, tratamento de máximo zero, quatro controles rápidos e painel de ajuste exato. A barra transita em 350 ms; `prefers-reduced-motion` desliga a transição. O valor numérico vem da ficha confirmada, não da animação.
- `game-action` autentica o JWT, verifica conta ativa e propriedade da ficha pessoal ou vínculo do jogador/mestre à ficha de campanha, relê ficha e instâncias, calcula máximo pelo motor de efeitos e passa somente delta autorizado à RPC. O cliente não envia o máximo efetivo nem o novo valor atual.
- A migration 07 prepara `game_actions`, RLS de leitura, índice de histórico e `record_resource_action` concedida somente a `service_role`. A função trava a linha da ficha, confere revisão, limita o atual a 0–máximo efetivo, atualiza o JSON e registra antes, delta, depois, ator e comando na mesma transação. O mesmo comando retorna o registro anterior. Os cliques rápidos são enfileirados na UI.
- A ficha pessoal e a cópia da campanha são selecionadas por IDs separados. O jogador dono da instância pode agir sobre recursos sem receber edição geral da ficha; o mestre da campanha também pode. Ataques e dano continuam usando o motor de rolagens da Etapa 06, sem alteração automática de PV.

## Ainda não concluído

Consumíveis, conjuração com gasto de PE e ativação de efeito numa transação, aplicação de dano a outro alvo, resistências oficiais e histórico de todas as ações de inventário/condições **não foram implementados**. Os botões existentes de equipamento e poder continuam salvando a instância com revisão, mas não constituem uma operação de jogo atômica. A revisão da ficha é conferida ao alterar recursos; alterações simultâneas em `content_instances` que mudem o máximo efetivo ainda exigem controle transacional adicional. Deltas de recurso não aceitam valor negativo excepcional nem excedente; as opções manuais antigas da ficha não se aplicam a essa RPC. Ação de definir valor atual a partir do painel numérico não tem RPC absoluta, apenas delta a partir do valor exibido.

O histórico de `game_actions` tem RLS, mas ainda não possui painel próprio. Nenhuma verificação de Auth/RLS/Storage/Edge Function foi feita no Supabase real. Os testes automatizados são unitários e de serviços simulados; não provam implantação. A importação dos módulos compartilhados pelo runtime Deno também precisa ser testada com a CLI Supabase antes da publicação.

## Implantação posterior

1. Revisar as migrations 06 e 07 e executar em ordem apenas num ambiente autorizado. Não usar `db reset`.
2. Publicar `dice-roll` e `game-action` com segredo administrativo somente no servidor, `SUPABASE_URL` e `ALLOWED_ORIGINS`. Conferir JWT e imports locais.
3. Homologar com duas contas e campanhas, duplicação de `command_id`, dois cliques rápidos, alteração concorrente, máximo afetado por equipamento, falha de rede, conta bloqueada e histórico. Somente depois publicar o frontend.

Não houve commit, push, deploy nem escrita remota nesta etapa. Próximo trabalho técnico antes da Etapa 08: fechar transações de inventário/rituais/dano e a consistência entre revisões de ficha e instâncias.

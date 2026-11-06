# Etapa 08 — progressão por NEX (implementação local)

Auditoria: o NEX inicial 5% já existia na criação; a ficha permitia número livre até 100%; `progressionSteps` só reconhecia 5–95; recursos automáticos usavam coeficientes comunitários identificados, sem certificação oficial. O histórico era um array editável da ficha, e não havia operação de evolução no servidor. A Etapa 06 e a parte de ações da Etapa 07 continuam locais, sem implantação remota verificada. A última migration local anterior era `20261107120000_game_resource_actions.sql`.

## Implementado

- `src/domain/rules/progression.js` define a sequência única de vinte marcos: 5, 10, …, 95, 99. `getNextNex(95)=99`, `getNextNex(99)=null`, `getPreviousNex(99)=95`. `nexPath` percorre todos os estágios em avanço ou correção; 12, 96–98 e 100 são inválidos no perfil padrão. A prévia clona a ficha, recalcula recursos pelo mecanismo existente e preserva PV/PE/SAN atuais.
- A aba Evolução mostra resumo, destino, caminho, máximos antes/depois e confirmação. O campo numérico livre de NEX foi removido. Fichas com NEX legado fora da sequência recebem aviso e não são normalizadas automaticamente. A tela exige salvar o rascunho antes de evoluir.
- `character-progression` autentica JWT e conta ativa, relê a ficha, verifica dono da original ou mestre da campanha, recalcula a prévia e cria o evento. O pedido do cliente não inclui benefícios, ficha modificada ou histórico fabricado.
- `20261108120000_character_progression.sql` exige documento v1 e NEX inicial 5% em toda nova ficha pessoal, bloqueia NEX inválido no perfil padrão e edição direta de NEX mesmo durante troca de perfil, cria histórico separado com RLS e oferece RPC apenas ao `service_role`. Fichas legadas já existentes são preservadas. A RPC trava a ficha, verifica revisão e caminho completo, atualiza ficha e evento na mesma transação e devolve o mesmo evento para repetição do `command_id`. Não altera migrations anteriores. Referências a fichas excluídas ficam nulas no histórico, preservando o registro sem impedir a exclusão.
- No NEX 99, recursos automáticos são calculados no marco de 95% e preservados como máximos manuais **após confirmação explícita**, pois a fórmula comunitária existente só cobre 5–95. O valor atual não é curado. Esta é uma escolha de conservação de dados, não uma regra oficial para 99%.

## Limitações

O fluxo confirma o estágio e recalcula apenas benefícios já configurados na ficha. Não há catálogo verificado de concessões de classe, trilha, poderes, rituais ou graus de treinamento por marco. Portanto, **não atribui esses benefícios automaticamente** nem declara a progressão oficial completa. Escolhas obrigatórias, pré-requisitos, aquisição de Criações e reversão de benefícios dependentes continuam pendentes. O retrocesso muda NEX e recursos conforme a configuração existente, mas não remove poderes nem decisões anteriores; deve ser usado como correção supervisionada. NEX e nível permanecem perfis separados; não há conversão fixa.

O histórico da ficha ganha um evento no mesmo comando, e `progression_events` guarda snapshot e autor. A migração foi executada somente em PGlite local com cenários de bloqueio de edição direta, permissão de RPC, revisão, caminho completo, idempotência sequencial, isolamento da cópia de campanha e exclusão de ficha. A migration e a Edge Function não foram executadas no Supabase; RLS real, idempotência concorrente e importação Deno não foram homologados remotamente. As migrations 06 e 07 também permanecem pendentes de implantação conforme seus relatórios.

## Implantação posterior

Revisar e aplicar as migrations 06, 07 e 08 **em ordem**, apenas após confirmar o histórico real do banco. Publicar `dice-roll`, `game-action` e `character-progression` com segredo administrativo somente no servidor e `ALLOWED_ORIGINS`. Testar com duas contas e duas campanhas: alteração direta de NEX negada, 95→99, 99 sem próximo, repetição de comando, conflito de revisão, bloqueio de conta, recurso atual preservado e histórico isolado. Não usar `db reset`. Não houve deploy, commit ou push nesta etapa.

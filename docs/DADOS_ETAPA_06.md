# Etapa 06 — rolagens auditáveis (implementação local)

Diagnóstico: havia apenas `rollSkill` local, sem histórico e sem servidor autoritativo. Contratos de dados v1 e motor de efeitos da Etapa 05 foram reaproveitados. Última migration local anterior: `20261105120000_character_creation_foundation.sql` (004). O histórico remoto 001–004 foi informado e documentado anteriormente, mas não foi consultado nesta etapa. O Documento Mestre foi lido nas etapas anteriores; suas regras oficiais específicas ainda exigem verificação.

## Camadas

- `src/domain/dice/engine.js`: parser sem código dinâmico para somas/subtrações de constantes e grupos `NdF` positivos, até 120 caracteres, 20 parcelas, 100 dados por grupo, 200 dados totais e 1000 faces. A avaliação preserva cada dado, seleção `all/highest/lowest`, descartes e bônus. Web Crypto usa rejection sampling, sem viés de módulo. Injeção de fonte é usada apenas em testes unitários; a Edge Function usa a fonte padrão.
- `supabase/functions/dice-roll/handler.js`: autentica JWT, exige conta ativa, verifica dono/mestre/membro, relê ficha e instâncias, usa o motor de efeitos e calcula rolagens manuais, perícias, ataques configurados e danos. O cliente não envia números sorteados, total, treino nem efeitos resolvidos. O atributo determina a quantidade de d20 no perfil existente; atributo 0 usa o menor de dois. Não há classificação automática de crítico ou sucesso sem regra verificada.
- `supabase/migrations/20261106120000_dice_roll_history.sql`: cria `dice_rolls`, índices de histórico, RLS de leitura por visibilidade e RPC de gravação concedida somente a `service_role`. `actor_id` vem do JWT validado na Edge Function. `(actor_id,command_id)` é único; a RPC devolve o registro anterior para repetição idêntica e verifica a revisão da ficha na mesma transação do insert. A tabela não concede escrita ao cliente. Não há UPDATE/DELETE para resultados.
- UI: botão discreto da perícia, rolagens de ataque/dano configurados e painel manual/histórico na ficha. Resultado individual e cálculo ficam recolhidos; CSS atual respeita `prefers-reduced-motion`. A animação existente apenas revela o resultado recebido e não gera números.

## Limites e segurança

**Não operacional remotamente até aplicar a migration e publicar `dice-roll`.** Nenhuma das duas ações foi executada aqui. Os testes unitários não comprovam RLS remoto, JWT no gateway, importação do domínio pelo runtime Deno nem comportamento real em duas contas. Antes do deploy, validar a importação relativa da Edge Function com Supabase CLI e executar testes de integração com duas contas e duas campanhas.

O snapshot guarda dados, resultado, seleção, bônus, resolução e regras da hora da rolagem. Para visibilidade de campanha, nomes de fontes de efeitos são redigidos para não revelar uma Criação reservada; um registro separado e privado de detalhamento completo do mestre ainda não existe. Rolagens ocultas usam RLS e resposta da função restrita ao mestre, mas subscription, acesso cruzado e falha de rede precisam de homologação real. O histórico é paginado em blocos de 20.

Crítico, falha especial, explosão, rerrolagem, multiplicação de dano crítico, dificuldade, consumo de recursos e aplicação de dano a alvos **não são automáticos**. Falta confirmar regras específicas e implementá-las como perfis versionados. O parser não aceita dados negativos nem operadores diferentes de soma/subtração; não corrige entradas inválidas. Ataques exigem contexto (`melee`/`ranged`) e perícia escolhidos explicitamente. Dados de Criações sem vínculo à ficha não têm botão próprio. A ficha local com edições ainda não salvas não participa da rolagem: a função lê a revisão persistida.

## Implantação posterior

1. Revisar a migration e o diff. Aplicar apenas `20261106120000_dice_roll_history.sql` em ambiente autorizado, após confirmar 001–004; não usar `db reset`.
2. Publicar `dice-roll` com `SUPABASE_URL`, chave administrativa **somente no servidor** e `ALLOWED_ORIGINS`, após conferir a configuração de JWT em `supabase/config.toml`. Não colocar segredo `VITE_`.
3. Homologar JWT, rolagens e histórico com jogador, mestre, conta bloqueada, duas campanhas e uma rolagem oculta; repetir o mesmo `command_id`, simular conflito de revisão e falha de persistência. Só então publicar o frontend.

Não houve migration remota, deploy, commit ou push nesta etapa.

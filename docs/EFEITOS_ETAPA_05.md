# Etapa 05 — motor local de efeitos

Estado: integração local em 06/11/2026. Foram lidos o Documento Mestre (22 páginas, extração com alguns caracteres danificados), os contratos v1, as migrations 001–004, Criações, ficha, origem, conteúdo e rolagem. Nenhuma migration 005 existe no repositório e nenhuma foi criada ou executada remotamente.

## Arquitetura e precedência

`src/domain/effects/engine.js` resolve efeitos em funções puras. `sources.js` extrai fontes da ficha, origem e snapshots de `content_instances`, sem consultar modelos novamente nem modificar bases. Uma fonte é identificada por instância e efeito. Regras `system/version` incompatíveis, contrato inválido, contexto ausente, gatilho não confirmado, fonte inativa, item desequipado e duplicatas são ignorados com motivo. O resultado contém valor, fontes aplicadas/ignoradas, dependências e passos de explicação.

Ordem configurada nesta versão: `replace`, `minimum` (piso), `maximum` (teto), `add/subtract` e `multiply`, com prioridade decrescente e desempate estável por identificador. Arredondamento opcional `none/floor/ceil/round/trunc`. `stack`, `highest`, `lowest` e `replace` são tratados por tipo de bônus e operação; políticas conflitantes para o mesmo grupo fazem o grupo inteiro falhar fechado. Essa ordem é **política do MESA**, não regra oficial dos livros. Efeitos recusam números não finitos, limites excedidos e autorreferência direta; cálculos derivados são feitos em passagem única a partir de bases imutáveis.

O contrato v1 já aplicado aceita `attribute`, `skill`, `defense`, `attack`, `damage`, `movement`, `resource_max` e `resistance`. Para teste associado a atributo usa-se `skill:test:agility` (ou outro atributo), diferente de `attribute:agility`. Dano corpo a corpo usa `damage:melee`. Um gatilho `condition:<id>` aplica somente enquanto a condição registrada estiver ativa. Gatilhos desconhecidos não são ativados por inferência. O editor de Criações aceita chaves livres compatíveis com o contrato; o autor deve configurá-las explicitamente. Não há migração de schema nem novos enums.

## Integração

- Atributos, perícias, máximos de recursos e Defesa consultam o resolvedor. Treino, bônus-base, penalidade e ajustes manuais continuam separados. A origem legada é convertida em fonte rastreável na leitura; suas duas perícias treinadas não viram um segundo bônus de treino.
- A rolagem existente de perícia usa o mesmo `skillTotal` mostrado na ficha e guarda o detalhamento no resultado local. Ela não é persistida nem enviada ao servidor.
- `content_instances` usa seu snapshot, quantidade, equipamento, modificações, maldições, ajustes e estado. O editor associa cópias de modificações/maldições autorizadas pela biblioteca visível e oferece ativar/desativar, equipar/desequipar, encerrar e avançar turno/rodada manualmente. A alteração é salva com filtro `id + revision` e RLS existente. A ficha pessoal e a cópia de campanha têm consultas/IDs separados.
- A ficha permite controlar seus efeitos diretos em `modules.effect_state_v1`. Os estados das instâncias ficam em `data.state`, ambos existentes no contrato v1. Renderizar não avança duração. O avanço ocorre somente em comando explícito; recarregar deve ler o estado persistido. Temporizações de cena, sessão e segundos não têm relógio automático.
- Recursos recalculam o máximo efetivo sem curar o atual. `materializeResources` salva apenas a base calculada sem efeitos. Quando o máximo cai, o atual permanece, salvo se a opção preexistente de limitar ao salvar estiver ativada.
- O painel de combate mostra os ajustes de ataque e dano para contexto `melee` ou `ranged` escolhido explicitamente. Rolagem e consumo de recursos de ataques/rituais não são executados nesta etapa.

## Segurança e implantação

O banco já valida documentos v1, mantém snapshots imutáveis, controla edição por dono/mestre de campanha via RLS e incrementa `revision`. O cliente filtra `id + revision` antes de salvar ficha ou instância. Não há chave administrativa no frontend. A autorização efetiva depende das políticas instaladas no Supabase; o controle visual sozinho não é barreira de segurança. O JSON da instância permite que um editor autorizado incorpore documentos de modificação/maldição em um snapshot sem referência relacional verificável. O banco não comprova a origem de cada efeito embutido nem recalcula resultados; validação autoritativa e trilha de comandos exigem backend/migração futura antes de uso competitivo ou automação de sessão.

Não é preciso aplicar migração para esta integração local se 001–004 estiverem instaladas. Para publicação: revisar o diff, executar `npm test`, `npm run build` e `git diff --check`; homologar com contas reais em ambiente autorizado, inclusive duas contas, duas campanhas, persistência após recarga, conflito entre abas, acesso negado e Storage. Não reaplicar migrations nem executar `db reset`. O teste real de Storage foi adiado pelo proprietário. Não houve deploy, commit, push ou escrita remota nesta etapa.

## Pendências explícitas

- `modify_dice` possui resolução estrutural separada com política explícita `append`, sem rolar dados nem entrar no valor numérico. Acumulação/condições de dados sem política própria são ignoradas. Rolagens de ataque e histórico avançado pertencem à Etapa 06.
- Rituais podem ter definição de efeito, mas não há conjuração, gasto de PE, aplicação temporária separada ou geração automática de condição. Isso depende da ação autoritativa e da Etapa 07.
- O campo de habilidade de origem ainda é texto separado dos efeitos da origem; remover só esse texto não prova quais bônus devem desaparecer. É necessário um vínculo de identidade versionado antes de automatizar essa remoção.
- Deslocamento e resistências exibem valor efetivo no painel de combate, mas não disparam ações. `attack` e `damage` exibem ajuste, sem executar rolagem. `minimum`/`maximum` e acumulação são configurações do MESA, não certificações de regras oficiais.
- Persistência real, controle cruzado de permissões, múltiplas abas e banco Supabase remoto não foram testados nesta etapa. Testes unitários e PGlite local não substituem a homologação real.

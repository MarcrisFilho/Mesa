# Importador de campanha por JSON, versão 2

O formato `mesa-campanha` versão 2 cria fichas de NPC completas, NPCs sem ficha e criaturas a partir de um arquivo. O guia para usuários e IAs é `public/docs/mesa-campanha-json.pdf`; o exemplo é `public/docs/mesa-campanha-exemplo.json`. Arquivos da versão 1 seguem o mesmo caminho de antes e continuam válidos.

## O que limitava a versão 1

- Trilha, patente, idade, afinidade, evolução, inventário, rituais, condições e segredos não tinham campo.
- Habilidades viravam texto nas Observações. Nada aparecia na aba Habilidades.
- A origem era só um nome, sem perícias nem poder.
- Sobrevivente era recusado.
- Ataques não se ligavam a armas, munição ou modificações.
- A gravação fazia até três inserções separadas. Uma falha no meio deixava parte do arquivo gravada.
- Em criaturas, faltavam PV atual, lados do dado, modificador separado, dados fixos no ataque, texto de elementos, observação de sentidos e segredos.

## Como funciona

1. O navegador lê o arquivo. Na versão 2, carrega os catálogos oficiais e as criações pelo cache de sessão já usado na ficha.
2. `src/domain/campaign-import*.js` resolve nomes, valida e monta a ficha com as mesmas funções da tela: evolução (`applyNexAdvancement`), origem, equipamento, recursos, defesa e contratos.
3. A prévia mostra erros, avisos, novas criações e o conteúdo de cada ficha.
4. Ao confirmar, uma chamada a `import_campaign_entities` grava tudo em uma transação.

| Arquivo                                                         | Papel                                               |
| --------------------------------------------------------------- | --------------------------------------------------- |
| `src/domain/campaign-import.js`                                 | Entrada, versões, NPC sem ficha, criatura, plano    |
| `src/domain/campaign-import-v2.js`                              | Ficha completa e linhas da prévia                   |
| `src/domain/campaign-import-evolution.js`                       | Marcos de NEX e histórico                           |
| `src/domain/campaign-import-content.js`                         | Inventário, melhorias, ataques, habilidades, rituais |
| `src/domain/campaign-import-catalog.js`                         | Busca nos catálogos e criações homebrew             |
| `src/domain/campaign-import-readers.js`                         | Leitores comuns às duas versões                     |
| `src/domain/rules/progression-choices.js`                       | Escolhas por marco mostradas na aba Evolução        |
| `src/lib/campaign-import-repository.js`                         | Chamada da gravação                                 |
| `supabase/migrations/20261221120000_campaign_import_rpc.sql`    | Função `import_campaign_entities`                   |

### Regras de valores

- Atributos e perícias do arquivo são finais. A evolução é refeita a partir do NEX 5% com os valores reduzidos pelas próprias escolhas; depois os finais são restaurados.
- Recurso omitido fica automático. Recurso informado é o máximo final e vira manual, com a base descontada dos bônus de itens.
- Defesa diferente do cálculo fica fixa, com aviso.
- Desvio de regra avisa. Estrutura inválida ou nome inexistente bloqueia a entrada.

## Cobertura

| Área da ficha                        | Situação                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| Nome, conceito, classe, NEX, idade   | Completa                                                                      |
| Trilha e evolução                    | Completa, com registro por marco e continuação pela tela                      |
| Origem oficial e personalizada       | Completa                                                                      |
| Sobrevivente e especialização        | Completa                                                                      |
| Patente                              | Completa; limite de itens por categoria só avisa                              |
| Atributos, perícias, proficiências   | Completa                                                                      |
| PV, PE, SAN e recursos extras        | Completa, automático ou fixo                                                  |
| Defesa, Esquiva, Bloqueio, DT        | Completa                                                                      |
| Inventário, munição, cargas, dinheiro | Completa; cargas são texto, como na ficha                                    |
| Modificações e maldições oficiais    | Completa, editável em Personalizar equipamento                                |
| Modificações e maldições homebrew    | Completa                                                                      |
| Ataques                              | Completa; bônus de ataque avulso vira perícia própria                         |
| Habilidades                          | Completa; sem efeito ou ataque, entra como texto para uso manual               |
| Rituais oficiais e homebrew          | Completa                                                                      |
| Condições                            | Completa; intensidade vai nas anotações                                       |
| Imunidades e vulnerabilidades        | Texto em Proteções; a ficha de personagem não as calcula                      |
| Descrição e segredo do mestre        | Completa                                                                      |
| Criatura                             | Todos os campos do editor, menos imagens                                      |
| Imagem de NPC sem ficha              | Id de imagem já existente na campanha                                         |
| Retrato e token de ficha ou criatura | Fora do arquivo: cada imagem pertence a uma ficha                             |
| Codinome, prestígio, crédito, PE por rodada, deslocamento especial | O MESA não tem o campo; vão para as Observações |

O catálogo do MESA não tem o poder Transcender para Ocultista. Isso é um limite do catálogo, não do importador.

## Segurança

- A função confere conta ativa e mestre da campanha. Só `authenticated` executa.
- Itens oficiais são comparados com o catálogo do banco; instantâneo alterado é recusado.
- Rituais oficiais passam pelo mesmo registro da ficha (`claim_official_ritual`).
- Segredos vão para `entity_secrets`. NPC importado nasce sem dono, então só o mestre lê.
- Criações existentes nunca são alteradas. Definição idêntica é reaproveitada.
- Imagem de outra campanha é ignorada e contada no resumo. Nenhum link é baixado.

## Impacto de recursos

- Arquivo da versão 1: nenhuma leitura nova.
- Arquivo da versão 2: até cinco leituras (quatro catálogos e criações), só quando ainda não estão no cache da sessão.
- Gravação: uma chamada no lugar de duas ou três inserções. Rituais oficiais viajam só como referência.
- Sem Realtime, Storage, Edge Function ou serviço novo.

## Publicação

Publicado em 18/12/2026, com autorização do Marcris: a migração entrou no projeto `vksrkkaeeeadhvikohyl` (o dry run listou só ela) e o frontend é o deploy `mesa-1g01qyf4o`, do commit `374a3fb`. O deploy anterior, para rollback, é `mesa-tpsg4poif`. A homologação com login (passo 5) ainda está pendente. A ordem seguida foi:

1. Conferir o projeto de destino e o histórico de migrações (veja `AGENTS.md`).
2. Rodar `npx supabase db push --dry-run`. A lista deve trazer somente `20261221120000_campaign_import_rpc.sql`. Havendo outra versão, interromper.
3. Aplicar a migração. Ela só cria uma função; o site atual continua funcionando.
4. Publicar o frontend e promover o deploy. O frontend novo depende da função, inclusive para a versão 1.
5. Homologar: importar o exemplo numa campanha de teste, abrir Dante Vilar, recarregar a página, conferir Evolução, Inventário, Habilidades e Combate, iniciar um combate e atacar. Entrar como jogador e confirmar que os NPCs e segredos não aparecem.

Não há Edge Function para publicar.

Rollback: voltar primeiro ao frontend anterior e depois executar `supabase/rollbacks/20261221120000_campaign_import_rpc.sql`. As fichas já importadas são fichas comuns e permanecem.

## Manutenção

- Testes: `tests/campaign-import.test.mjs` (versão 1) e `tests/campaign-import-v2.test.mjs` (versão 2, com banco local em PGlite e rolagens no manipulador real da Edge Function).
- Guia: `python scripts/generate-campaign-import-guide.py`. Precisa de `reportlab` e Node; os catálogos são lidos das migrações.

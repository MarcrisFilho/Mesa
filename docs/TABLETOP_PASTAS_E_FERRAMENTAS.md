# Tabletop: pastas, anotações e ferramentas (inspirado no World Craft)

Comportamentos trazidos como inspiração, adaptados ao visual de dossiê do MESA. Nenhuma marca, arte ou texto de outro site foi copiado.

## O que mudou

- **Pastas de cenas do mestre** (até 3 níveis). Cenas sem pasta ficam em "Soltos". Apagar uma pasta devolve as cenas para "Soltos" e sobe as subpastas. Cada cartão de cena tem um seletor "Pasta". Duplicar uma cena mantém a pasta.
- **Anotações do mestre por cena**, no painel Cena. Salvam 1,2 s depois de parar de digitar e ao sair do campo. Limite de 20 000 caracteres.
- **Faixas de ferramentas** nas laterais do mapa, só com ícones e dicas ricas (nome, atalho, o que faz, como usar). Esquerda: Mover (V), Medir (M), Ping (P), zoom e Ajustar à tela (F). Direita do mestre: Cenas e pastas, Personagens, Combate, Dados e Trazer todos para cá. Direita do jogador (com o painel recolhido): Meu personagem, Mapa, Dados e Combate.
- **Régua**: mostra quadrados e metros (1 quadrado = 1,5 m). O tamanho do quadrado em pixels do mapa é ajustável e fica salvo no navegador, por cena.
- **Ping**: um ponto pisca por 1,8 s para todos que estão na mesma cena.
- **Trazer todos para cá**: o mestre leva a visão dos jogadores para o ponto que está vendo (só na cena ativa).
- **Papel milimetrado** sob o mapa, **cartão "Mesa pronta"** quando não há cena e **arrastar e soltar** a imagem de um mapa sobre a mesa (abre o enquadramento já com o arquivo).
- **Equipe**: cada pessoa escolhe, na própria tela, entre barras completas, só retratos (anel de PV e traço de SAN) ou esconder o painel. A escolha fica no navegador.
- **Avisos curtos** (etiqueta de papel) para pasta criada, cena movida e visão trazida pelo mestre.

## Banco de dados

Migração `20261212120000_tabletop_scene_folders_notes.sql`:

- `tabletop_scene_folders`: só o mestre da campanha lê e escreve (RLS). Gatilho impede pasta de outra campanha, ciclos e mais de 3 níveis.
- `tabletop_scenes.folder_id`: `on delete set null`; gatilho impede usar pasta de outra campanha.
- `tabletop_scene_notes`: tabela separada porque o jogador pode ler a linha da cena ativa (inclusive `description`). Só o mestre lê e escreve.
- Nada entra na publicação do Realtime. Tudo cai em cascata quando a campanha é apagada. A impressão digital da exclusão definitiva não usa essas tabelas.

Se o site for publicado antes da migração, a lista de cenas continua como antes (sem o botão "Pasta") e as anotações mostram "As anotações ainda não estão ativas no banco".

## Ordem de publicação

No PowerShell, com `MESA_SUPABASE_REF` apontando para o projeto oficial:

```powershell
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
```

1. O dry run deve listar **somente** `20261212120000_tabletop_scene_folders_notes.sql`. Se aparecer qualquer outra versão, pare.
2. Aplicar: `npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --skip-vault`.
3. Publicar o site pela Vercel CLI. Nenhuma Edge Function muda.

Rollback do site: promover o deploy anterior na Vercel. A migração só adiciona tabelas e uma coluna opcional, e o site antigo continua funcionando com ela aplicada.

## Impacto de recursos

- Régua, dicas, equipe compacta, papel milimetrado e arrastar mapa: só no navegador, sem rede.
- Pastas: 1 consulta pequena por abertura da Mesa pelo mestre; cada ação de pasta é 1 escrita. Sem Realtime.
- Anotações: 1 leitura ao abrir o painel Cena de uma cena; 1 escrita depois de parar de digitar.
- Ping e "trazer todos": 1 canal de broadcast por cena aberta (na mesma conexão do Realtime) e 1 mensagem por ping/aviso. Ping limitado a 1 a cada 0,6 s por pessoa. Nada é gravado no banco.
- Nenhuma imagem a mais é baixada.

## Limites

- O canal de broadcast é público (nome com o id da cena). Os jogadores só aceitam "trazer todos" quando o remetente informado é o dono da campanha, mas esse campo não é verificado pelo servidor. Para um grupo fechado de amigos, o risco é aceitável.
- Testes locais (PGlite e Chromium com Supabase falso) não provam o Realtime real; ping e "trazer todos" precisam de conferência com duas contas no oficial.

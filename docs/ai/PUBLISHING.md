# Publicação

Só com autorização do Marcris. O deploy pelo Git está desligado (`vercel.json`): enviar uma branch não publica nada.

- Site: `https://mesa-pi-lilac.vercel.app`. Projeto Vercel `mesa`, time `marcrisfilhos-projects`.
- Quem responde a dúvida "o que está no ar": `get_deployment` com `idOrUrl: mesa-pi-lilac.vercel.app` e `withGitRepoInfo: "true"`.

## Só site (sem mudança no banco)

Com as ferramentas da Vercel. Carregue as três de uma vez: `create_deployment`, `get_deployment`, `request_promote`.

1. Commit e push da branch. Anote o deploy atual, para voltar atrás.
2. `create_deployment` com `slug: marcrisfilhos-projects` e corpo `{"name": "mesa", "project": "mesa", "target": "production", "gitSource": {"type": "github", "org": "MarcrisFilho", "repo": "Mesa", "ref": "<branch>", "sha": "<commit completo>"}}`.
3. `get_deployment` no id novo até `READY` (o build leva menos de 1 minuto).
4. **O domínio não muda sozinho.** `request_promote` com o id do deploy e o do projeto (`projectId`, que vem na resposta do passo 2).
5. `get_deployment` no domínio: o id deve ser o novo. Isso basta para confirmar a troca.

Não baixe o JavaScript do site para conferir uma mudança: o arquivo é minificado e passa de 40 mil caracteres. Não liste todas as variáveis de ambiente para checar uma: filtre pelo nome, ou confira o recurso no site.

**Voltar atrás:** `request_promote` com o id do deploy anterior.

## Com migração ou Edge Function

Nível 4. Leia `AGENTS.md` e a seção "Publicação de migrações Supabase" do `README.md`. Ordem: banco, Edge Function, site. A lista do dry run precisa trazer só as versões aprovadas. O site antigo tem de continuar funcionando com o banco novo.

Recurso novo que depende de migração usa uma flag `VITE_*` (ver `.env.example`). Mudar a flag exige novo deploy.

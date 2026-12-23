# Rede, banco e migrações do MESA

Visão geral, comandos e níveis de trabalho estão em [CLAUDE.md](CLAUDE.md). Este arquivo vale para tarefas que tocam rede, banco, Storage, Realtime, login, Edge Functions ou migrações.

## MESA LOW EGRESS

Antes de alterar um fluxo que usa rede, banco de dados, Storage, Realtime, autenticação ou Edge Functions, consulte a [política MESA LOW EGRESS](docs/performance/MESA_LOW_EGRESS.md), os [orçamentos por ação](docs/performance/NETWORK_BUDGETS.md) e o [checklist de implementação](docs/performance/OPTIMIZATION_CHECKLIST.md). A política rege o código e preserva a liberdade de uso dos jogadores.

- Preserve autorização, RLS, autoridade do servidor, permissões, qualidade visual, mecânicas e as otimizações existentes.
- Reutilize os serviços e caches existentes. Meça mudanças relevantes antes e depois com fixtures locais e registre exceções e limites da evidência.
- Inclua **Impacto de recursos** na entrega. Para mudanças sem efeito de rede, declare isso em uma linha.
- Execute os testes aplicáveis e `git diff --check`. Use ambiente local para testes de carga ou destrutivos. Alterações em produção, deploy e serviços adicionais exigem autorização.

O MESA utiliza React, Vite, Supabase e Vercel. O [relatório de Egress](docs/arquivo/RELATORIO_EGRESS_MESA_V2.md) registra a homologação das otimizações e os pontos de restauração.

## Migrações Supabase

- Toda alteração SQL deve ter uma migração versionada em `supabase/migrations`. Se houver uma execução manual excepcional, registre o arquivo e o resultado e reconcilie o histórico com evidência antes da próxima publicação.
- Confira o projeto de destino e o histórico antes de cada publicação. Faça dry run antes de qualquer `db push`. Interrompa se a lista trouxer versões além das aprovadas, lacunas antigas ou divergências entre o banco e o histórico.
- Preserve arquivos já publicados. Alterações posteriores usam novas migrações. Uma exceção exige procedimento próprio com revisão e trilha de recuperação.
- Documente a ordem entre migrações, Edge Functions e frontend. Prepare o rollback e preserve a versão estável, o histórico e o esquema relevante antes de alterações remotas.
- Uma reparação de histórico exige evidência individual e autorização. Registre somente versões comprovadas. O esquema, os dados e permissões são avaliados separadamente.

O [roteiro de desenvolvimento](README.md#publicação-de-migrações-supabase) documenta a verificação pré-publicação. Consulte o [relatório de reconciliação](docs/arquivo/RELATORIO_RECONCILIACAO_MIGRACOES.md) para o bloqueio atual do MESA.

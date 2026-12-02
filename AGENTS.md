# Instruções para trabalhar no MESA

## MESA LOW EGRESS

Antes de alterar um fluxo que usa rede, banco de dados, Storage, Realtime, autenticação ou Edge Functions, consulte a [política MESA LOW EGRESS](docs/performance/MESA_LOW_EGRESS.md), os [orçamentos por ação](docs/performance/NETWORK_BUDGETS.md) e o [checklist de implementação](docs/performance/OPTIMIZATION_CHECKLIST.md). A política rege o código e preserva a liberdade de uso dos jogadores.

- Preserve autorização, RLS, autoridade do servidor, permissões, qualidade visual, mecânicas e as otimizações existentes.
- Reutilize os serviços e caches existentes. Meça mudanças relevantes antes e depois com fixtures locais e registre exceções e limites da evidência.
- Inclua **Impacto de recursos** na entrega. Para mudanças sem efeito de rede, declare isso em uma linha.
- Execute os testes aplicáveis e `git diff --check`. Use ambiente local para testes de carga ou destrutivos. Alterações em produção, deploy e serviços adicionais exigem autorização.

O MESA utiliza React, Vite, Supabase e Vercel. O [relatório de Egress](RELATORIO_EGRESS_MESA_V2.md) registra a homologação das otimizações e os pontos de restauração.

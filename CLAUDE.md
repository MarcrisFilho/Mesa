# MESA — guia rápido

Mesa virtual privada de Ordem Paranormal RPG para um grupo de amigos (9 contas fixas: admin, masters e players, incluindo `mestre.claude` e `jogador.claude` para testes do Claude). Projeto caseiro, uso casual. Regras completas de rede e migrações em @AGENTS.md.

## Stack

- Frontend: React 19 + Vite 6 + React Router 7 + TanStack Query, JavaScript puro, CSS próprio (`src/base.css` é o subconjunto do Bootstrap que sobrou).
- Backend: Supabase (Auth, Postgres com RLS, Realtime, Storage privado `mesa-images`, Edge Functions em `supabase/functions`).
- Hospedagem: Vercel, com deploy manual pela CLI (`vercel.json` desliga o deploy pelo Git).

## Onde fica cada coisa

- `src/pages/`: telas (Dashboard, ficha, campanha, Tabletop, Criações).
- `src/components/`: ficha (`character/`), Tabletop (`tabletop/`), combate (`encounters/`), NPCs e criaturas.
- `src/domain/`: regras do jogo, efeitos e dados. Sem rede, coberto por testes.
- `src/lib/`: consultas, cache (`query-cache.js`, `mesa-queries.js`), imagens privadas e o `sheet-write-coordinator.js` (autosave).
- `supabase/migrations/`: histórico SQL. Nunca edite um arquivo já publicado; crie uma migração nova.
- `docs/`: documentação por etapa. `docs/arquivo/`: relatórios longos antigos, só para consulta.

## Comandos

```bash
npm ci
npm run dev            # precisa de .env.local com VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY
npm test               # node --test, inclui SQL em PGlite; não acessa o Supabase
npm run build
npm run lint
npm run format         # Prettier
npm run preview:ficha  # ficha fictícia offline em http://127.0.0.1:5177
```

## Regras essenciais

- Nunca coloque secret key ou service_role em variáveis `VITE_` nem no frontend.
- Preserve RLS, autorização no servidor e as otimizações de cache existentes.
- Migrações, Edge Functions e deploy em produção só com autorização do Marcris.
- Ao trocar uma imagem de `public/assets/(backgrounds|sheet|branding)`, mude o nome ou o `?v=` da referência (cache de 7 dias na Vercel).
- Antes de entregar: `npm test`, `npm run build` e `npm run lint`. Em mudanças que usam rede, diga em uma linha o impacto de recursos.

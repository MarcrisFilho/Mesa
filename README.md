# MESA 🎲 — base privada

Plataforma de RPG online para um grupo fechado, com React, Vite, JavaScript, Bootstrap e Supabase Auth/PostgreSQL. Personagens pessoais, campanhas, convites e instâncias de fichas; tabletop, Storage, Realtime e tokens inteligentes continuam futuros.

## Configuração da autenticação

Siga **[AUTH_PRIVADA.md](docs/AUTH_PRIVADA.md)**: arquitetura, sete contas oficiais, variáveis, migração incremental, publicação da Edge Function, provisionamento interativo e testes pendentes.

**As migrações 001, 002 e 003 já foram aplicadas manualmente pelo proprietário. Não as reexecute nem altere retroativamente.** O proprietário informou que a publicação e as sete contas estão funcionando. A identificação interna usa aliases + de um Gmail pessoal configurado apenas no ambiente administrativo. Não repetir provisionamento/login/link da CLI.

A [fundação da Etapa 02](docs/FUNDACAO_ETAPA_02.md) está preparada localmente, sem implantação: contratos versionados, Criações, instâncias e imagens privadas. O histórico remoto da CLI ainda não registra 001–003; seguir o procedimento de reconciliação documentado antes de qualquer migração nova. A UI existente permanece inalterada.

A tela inicial oferece username/senha. Cadastro público e alternância livre de papéis foram substituídos por contas administradas pelo proprietário e roles admin/master/player. Cada conta tem biblioteca própria. O mestre edita a cópia de campanha, preservando o original do jogador. A senha temporária precisa ser trocada antes de acessar dados de jogo.

## Desenvolvimento local

Node 22 ou superior. Instale as dependências com `npm ci`. Configure apenas URL e chave publicável/anon do Supabase em `.env.local`, seguindo `.env.example`. Sem configuração, a aplicação mostra instruções de preparo. A Edge Function e a migração 002 precisam estar configuradas para autenticar.

```bash
npm run dev
npm run build
npm test
```

Os testes usam fixtures locais e não comprovam login real no Supabase. Para revisar o plano das sete contas sem chamadas de rede:

```bash
npm run accounts:plan
```

O provisionamento real exige credenciais administrativas locais, terminal interativo e autorização do proprietário. Veja o procedimento completo em AUTH_PRIVADA.md. Nunca colocar service_role, secret key ou senhas em variáveis VITE_, no frontend, Git ou logs.

## Escopo e documentação

A ficha atual é parcial: identidade/conceito no original, nome/notas/PV manuais na instância. Campanhas têm criação/consulta e convites; NPCs/criaturas são rascunhos. Não há catálogo validado dos livros, automações oficiais, tabletop ou tokens. PV manual não é cálculo oficial.

O Documento Mestre em docs continua sendo a referência do produto completo, preservada. Mudanças de escopo ficam em [DECISOES.md](docs/DECISOES.md). [AUDITORIA_0.1.md](docs/AUDITORIA_0.1.md) registra a auditoria anterior à autenticação privada; suas instruções antigas de cadastro/instalação são substituídas por AUTH_PRIVADA.md. Consultar também [LICENCIAMENTO.md](LICENCIAMENTO.md) antes de incorporar conteúdo dos livros.

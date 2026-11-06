# MESA 🎲 — base privada

Plataforma de RPG online para um grupo fechado, com React, Vite, JavaScript, Bootstrap e Supabase Auth/PostgreSQL. Personagens pessoais, campanhas, convites e instâncias de fichas; ficha interativa e integração de retratos privados. Tabletop, Realtime e tokens inteligentes continuam futuros.

## Configuração da autenticação

Siga **[AUTH_PRIVADA.md](docs/AUTH_PRIVADA.md)**: arquitetura, sete contas oficiais, variáveis, migração incremental, publicação da Edge Function, provisionamento interativo e testes pendentes.

**As migrações 001, 002 e 003 já foram aplicadas manualmente pelo proprietário. Não as reexecute nem altere retroativamente.** O proprietário informou que a publicação e as sete contas estão funcionando. A identificação interna usa aliases + de um Gmail pessoal configurado apenas no ambiente administrativo. Não repetir provisionamento/login/link da CLI.

A [fundação da Etapa 02](docs/FUNDACAO_ETAPA_02.md) está aplicada: contratos versionados, Criações, instâncias e imagens privadas. O histórico remoto registra 001–004; não reaplicar. A [Etapa 03](docs/FICHA_ETAPA_03.md) entrega o editor compartilhado de fichas, com validação local e homologação real pendente.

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

A ficha oferece identidade, atributos, perícias, recursos, combate, inventário, habilidades, rituais, condições e evolução. Cálculos comunitários são opcionais e identificados; regras oficiais completas ainda não foram verificadas. Campanhas e convites permanecem disponíveis. Veja [entrega, limitações e roteiro de teste](docs/FICHA_ETAPA_03.md). O [complemento da Etapa 03](docs/REFINAMENTO_ETAPA_03.md) acrescenta perícias compactas, rolagens locais reais e criação guiada com origem conectada.

O Documento Mestre em docs continua sendo a referência do produto completo, preservada. Mudanças de escopo ficam em [DECISOES.md](docs/DECISOES.md). [AUDITORIA_0.1.md](docs/AUDITORIA_0.1.md) registra a auditoria anterior à autenticação privada; suas instruções antigas de cadastro/instalação são substituídas por AUTH_PRIVADA.md. Consultar também [LICENCIAMENTO.md](LICENCIAMENTO.md) antes de incorporar conteúdo dos livros.

## Criações personalizadas

A biblioteca de [Criações](docs/CRIACOES_ETAPA_04.md) possui editores por categoria, imagens privadas e pedidos de compartilhamento. O relatório registra os limites e a homologação real pendente.
## Etapa 05 — efeitos

O motor local de efeitos, sua precedência, integrações e limites estão documentados em [docs/EFEITOS_ETAPA_05.md](docs/EFEITOS_ETAPA_05.md). Os resultados derivados não substituem valores-base; a homologação com Supabase real permanece pendente.

# Auditoria técnica e estabilização 0.1

Data: 04/11/2026. Escopo: implementação existente, sem novas funcionalidades.

O Git estava limpo no início. Não foram feitos commit, push, migrações remotas ou uso de credenciais reais. O Documento Mestre foi extraído integralmente com pypdf (22 páginas) e permaneceu inalterado. Também foram lidos README, LICENCIAMENTO, DECISOES, todos os arquivos de src, configurações e a migração 001.

## 1. Arquitetura atual

SPA em React 19/JavaScript, Vite, React Router, Bootstrap CSS, CSS próprio e Lucide. AuthContext acompanha a sessão do Supabase; RequireAuth protege a navegação. As páginas acessam diretamente a Data API e duas RPCs do PostgreSQL pelo supabase-js. Não há API Node própria, Storage ou Realtime implementados. A autorização efetiva pertence ao banco, independentemente do modo visual jogador/mestre.

Tabelas: profiles, characters, campaigns, campaign_members, campaign_invites e campaign_characters. Triggers criam perfis e atualizam updated_at. A RPC de ingresso copia nome, conceito e sheet_data do original em uma transação; source_character_id é referência de origem, sem sincronização. Os pacotes de regras são apenas dois identificadores, sem catálogo ou motor de regras.

O rewrite de vercel.json atende rotas de SPA; não foi validado em deploy real. vite.config.js usa o plugin React padrão. As dependências declaradas têm uso na aplicação; não foi encontrada razão comprovada para removê-las ou trocar versões. package.json e lockfile foram preservados.

O PDF descreve uma arquitetura futura com Express/Socket.IO, Zod, monorepo e testes. README cita Realtime Broadcast futuro, em divergência com o transporte do PDF. A versão atual usa Supabase/RPC/RLS; a escolha futura de transporte precisa de registro de decisão, sem alterar silenciosamente a baseline. O roadmap do README também precisa ser reconciliado com a fatia vertical do capítulo 17 antes de iniciar a próxima fase.

## 2. Funcionalidades encontradas

“Implementado” nesta tabela significa presente no código; os fluxos de banco não foram executados.

| Área | Situação da implementação |
| --- | --- |
| Tela sem configuração | Implementada e observada no navegador local |
| Cadastro, login, logout, sessão | Implementados; confirmação e renovação dependem de validação real |
| Painéis jogador/mestre | Implementados na mesma conta; modo não concede privilégios globais |
| Personagens pessoais | Criar, listar, editar nome/conceito e excluir; sem limite de quantidade na aplicação |
| Campanhas | Criar, listar e consultar; edição/exclusão existem no SQL/RLS, sem interface |
| Convites | Gerar, copiar, revogar/reativar, preview público e ingresso por RPC; limites padrão de 7 dias/20 usos |
| Instância de personagem | Cópia independente por campanha; um personagem por jogador/campanha; jogador consulta, mestre edita |
| NPCs/criaturas/outras entidades | Criar, listar e editar nome, notas e PV manuais; exclusão permitida no SQL, sem interface |
| Ficha completa | Parcial: identidade/conceito no original; nome/notas/PV na instância; JSON extensível no banco |
| Recuperação de senha, aprovação/remoção de membros, edição delegada | Ausentes |
| Histórico, revisão, desfazer, conflitos de edição | Ausentes |
| Catálogo validado, regras, progressão, rolagens, combate | Ausentes |
| Storage, uploads, tabletop, cenas, tokens e sincronização em tempo real | Ausentes |
| Exportação, exclusão de conta, políticas de privacidade, permissões por campo | Ausentes |

R-01 é parcial por faltar recuperação de senha; R-02, por faltar aprovação/recusa; R-03 possui o fluxo de cópia no código; R-04 é parcial pela interface restrita a nome/notas/PV e ausência de auditoria. Nenhum deles foi certificado por teste integrado. Os demais P0/P1 não estão completos. A edição integral dos dados de jogo da instância é permitida via sheet_data ao mestre, mas ainda não há editor completo desses dados.

## 3. Achados por gravidade

### Alta

- **H-01 — Reatribuição de instâncias:** UPDATE de campaign_characters permitia ao mestre alterar owner_id, source_character_id, kind e mover uma instância entre campanhas que ele próprio administra. A leitura pelo owner_id não exigia associação à campanha. Um mestre poderia atribuir a ficha a um usuário alheio e expor seu conteúdo, conhecendo o UUID desse usuário. Não foi identificado caminho equivalente para um jogador editar uma campanha de outro mestre. Corrigido com grants por coluna e leitura condicionada à associação.
- **H-02 — Grants herdadas:** GRANT adiciona privilégios; o SQL original não retirava privilégios preexistentes das roles da API. Projetos com defaults amplos poderiam conservar TRUNCATE, que não é filtrado por RLS. Condicional à configuração do banco; não houve exploração ou inspeção de projeto remoto. Corrigido com REVOKE explícito nas seis tabelas e concessões mínimas; execução das funções também foi explicitada.

### Média

- **M-01 — Integridade na exclusão de conta:** ON DELETE SET NULL de campaign_characters.owner_id conflituava com CHECK exigindo proprietário para player_character. Corrigido para permitir instâncias órfãs após exclusão da conta, preservando o conteúdo da campanha. A RPC continua exigindo usuário/proprietário válido; clientes não podem criar player_character diretamente. Excluir apenas o original continua anulando source_character_id, sem apagar a cópia.
- **M-02 — Configuração inválida:** URL arbitrária poderia causar exceção durante createClient. Corrigido com validação local de URL e tipo da chave; configurações ausentes/inválidas mostram a tela de preparo. Chaves sb_secret e JWT com role diferente de anon são rejeitadas. Isso não valida autenticidade, conectividade ou configuração remota, nem remove um segredo já embutido em um build Vite.
- **M-03 — Estados assíncronos:** rejeições em sessão, exclusão, criação rápida, ingresso e edição podiam deixar carregamento/ação presos ou erros invisíveis. Corrigido com catch/finally, feedback acessível e bloqueio de exclusão durante operação. Atualizações/exclusão agora exigem retorno de uma linha para não anunciar sucesso quando RLS ou concorrência afetarem zero registros.
- **M-04 — Dados da tela anterior:** páginas de campanha/personagem/convite podiam manter dados e rascunhos ao mudar parâmetros ou falhar uma consulta. Corrigido com remontagem por conta/rota/modo, limpeza no carregamento e publicação da campanha somente após todas as consultas necessárias. O resultado inicial de getSession não sobrescreve um evento posterior de Auth.
- **M-05 — Convites:** confirmação de cadastro voltava ao início e perdia o destino do convite; criação rápida não mostrava seu erro; seleção incluía personagens incompatíveis. Corrigidos o retorno interno, a validação da origem de next, feedback e filtro de compatibilidade já exigido pela RPC. Confirmação por e-mail permanece não testada.
- **M-06 — Acessibilidade:** logout estava oculto em telas pequenas; links só com ícones não tinham nomes explícitos; modal não continha foco nem tratava Escape. Corrigidos logout móvel, nomes acessíveis, diálogo nativo, restauração de foco, feedback dentro do diálogo, foco visível, status/alert e preferência por movimento reduzido. Validação com leitores de tela e do modal autenticado ainda pendente.
- **M-07 — JSON não confiável:** um original pode conter PV como objeto no sheet_data; após ingresso, renderizá-lo diretamente como filho React quebraria a lista do mestre. Corrigida a leitura de PV para aceitar apenas número finito não negativo. Isso não substitui a futura validação estruturada do JSON no banco/servidor.

### Baixa

- **L-01:** convites expirados/esgotados apareciam como ativos; rótulos corrigidos. Reativar não renova validade nem usos.
- **L-02:** tela de preparo tinha espaçamento excessivo e largura mínima causava rolagem horizontal a 320 px com scrollbar. Ajustados padding, quebra de texto e largura mínima; conferência local após ajuste sem overflow horizontal.
- **L-03:** README continha um apêndice UTF-16 com bytes NUL; removido apenas esse trecho corrompido.
- **L-04:** bundle JavaScript permanece acima de 500 kB minificado. É aviso de desempenho; divisão de código não foi necessária nesta estabilização.

## 4. Revisão estática do SQL após correções

| Objeto | Acesso previsto pelas políticas e grants |
| --- | --- |
| profiles | Usuário lê seu perfil e altera display_name; criação pelo trigger |
| characters | Proprietário cria/lê/edita/exclui seus originais; mestre de campanha não ganha acesso ao original de jogador |
| campaigns | Mestre cria/edita/exclui as próprias; membro lê a campanha em que participa |
| campaign_members | Usuário lê sua associação; mestre lê os membros de sua campanha; ingresso somente pela RPC |
| campaign_invites | Mestre lê/cria/exclui convites próprios e altera apenas is_active; contador, código, campanha, autor, validade e limite não são atualizáveis diretamente pelo cliente |
| campaign_characters | Mestre lê/cria entidades não jogador/edita conteúdo/exclui na própria campanha; jogador associado lê somente sua instância; vínculos e classificação não podem ser reatribuídos por UPDATE da API |
| preview_campaign_invite | anon/authenticated executam; só retorna ID/nome/descrição/pacote para convite utilizável |
| join_campaign_by_code | Só authenticated executa; verifica sessão, convite, propriedade e compatibilidade; rejeita mestre e membro já existente; copia ficha, cria associação e incrementa uso na mesma transação |

Há PKs UUID e PK composta nos membros, FKs, checks de nomes/tamanho/pacotes/tipo JSON/limites de convite e índice único parcial por jogador/campanha. Índices principais de proprietário e campanha estão presentes; alguns FKs de origem/autor não têm índice dedicado, questão de desempenho a medir com volume real.

Todas as seis tabelas habilitam RLS. Helpers SECURITY DEFINER usam search_path vazio, referências qualificadas e schema private; não há recursão direta entre políticas de campaigns e members. private deve continuar fora dos schemas expostos. As duas RPCs públicas têm entradas tipadas, sem SQL dinâmico. A RPC de ingresso bloqueia o convite com FOR UPDATE; PK/índice único protegem ingresso duplicado. Validade, limite, revogação, rollback e concorrência precisam ser exercitados em PostgreSQL/Supabase real.

O mestre conserva controle sobre TODO o conteúdo de jogo de suas instâncias (nome/notas/sheet_data), inclusive as dos jogadores. As colunas estruturais de vínculo ficam reservadas ao banco. Não existe trigger ou UPDATE de campanha que propague edições ao original. Excluir campanha tem cascata para membros, convites e instâncias; excluir original apenas anula a referência na instância.

Referências técnicas: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [grants por coluna](https://supabase.com/docs/guides/database/postgres/column-level-security) e [privilégios PostgreSQL](https://www.postgresql.org/docs/current/ddl-priv.html). A análise acima é inferência do código/SQL local, não comprovação de permissões aplicadas em um projeto remoto.

## 5. Arquivos modificados

- supabase/migrations/001_initial.sql: isolamento, grants mínimos e correção do CHECK de instância órfã.
- src/lib/supabase.js: validação da configuração antes de criar o cliente.
- src/lib/utils.js: leitura defensiva dos recursos manuais em JSON.
- src/context/AuthContext.jsx e src/App.jsx: rejeição de sessão, ordem dos eventos e isolamento de estado por conta/rota/modo.
- src/pages/AuthPage.jsx: retorno ao convite após confirmação e destino interno validado.
- src/pages/CharacterPage.jsx: carregamento, feedback, exceções e resultado das mutações.
- src/pages/CampaignPage.jsx: carregamento, mutações, estados dos convites, PV defensivo e diálogo acessível.
- src/pages/InvitePage.jsx: erros visíveis, compatibilidade e estados assíncronos.
- src/pages/Dashboard.jsx: anúncio acessível de erro existente.
- src/components/Shell.jsx e src/components/UI.jsx: logout, nomes acessíveis, status e modal.
- src/styles.css: responsividade, foco e movimento reduzido.
- README.md: remoção de bytes corrompidos e link para esta auditoria.
- docs/AUDITORIA_0.1.md: este relatório e roteiro de validação pendente.

Nenhuma dependência, stack, funcionalidade de produto ou Documento Mestre foi substituído. Não há dados simulados apresentados como operações reais.

## 6. Verificações e limites

| Verificação | Resultado / alcance |
| --- | --- |
| npm ls --depth=0 | Sem erros de dependências/peers reportados |
| npm audit --json | Zero vulnerabilidades conhecidas reportadas na execução; não garante ausência de vulnerabilidades |
| npm run build | Passou; aviso de chunk JS > 500 kB |
| npm run dev -- --host 127.0.0.1 --port 5173 --strictPort | Inicializou com Vite; resposta HTTP 200 na raiz/rota de convite e tela de preparo observada no navegador |
| Navegador sem configuração | Tela de preparo renderizada; sem erros/avisos nos logs capturados; conferência visual e de largura a 320 e 1280 px |
| git diff / git diff --check | Alterações revisadas, sem erros de whitespace; Git pode emitir avisos de conversão LF/CRLF no Windows |
| Testes / lint | Não executados: não há scripts configurados, conforme instrução da auditoria |
| SQL, RLS, Auth e CRUD | Inspeção estática apenas; nenhuma migração executada, nem local nem remota |
| Deploy Vercel, e-mail, clipboard, sessão expirada, dispositivos/tecnologias assistivas | Não validados de ponta a ponta |

Versões instaladas observadas: Node 24.19.0, npm 11.17.0, React/React DOM 19.3.1, Router 7.18.5, supabase-js 2.119.0, Bootstrap 5.3.8, Lucide 0.468.0, Vite 6.4.5 e plugin React 4.7.0. Extração do PDF usou pypdf instalado no Python do ambiente, sem adicionar dependência ao projeto.

## 7. Riscos e pendências de segurança

- Não certificar a aplicação como segura para público antes de testar RLS/grants com identidades distintas e anon. Ausência de testes automatizados de autorização é uma lacuna de alta prioridade.
- Convites são credenciais por posse, guardadas em UUID legível no banco; faltam hash e limitação de tentativas exigidos na baseline. O preview expõe metadados a qualquer pessoa com o link. Não colocar segredos em nome/descrição; esses dados já foram compartilhados por quem criou o convite.
- Revogar convite impede novos ingressos; não remove participantes existentes. Não há fluxo de expulsão/aprovação nem revogação de sessões por campanha.
- Jogador recebe a linha completa de sua instância, incluindo notes/sheet_data, mesmo se a interface não exibir todos os campos. Não guardar notas privadas do mestre nessas colunas. NPCs/criaturas de outros usuários não têm SELECT autorizado.
- Sem revision/controle de concorrência, duas abas do mestre podem sobrescrever mudanças. Não há log ou rollback de edição.
- sheet_data valida apenas o objeto raiz; não há schema para todos os campos internos nem limites próprios para tamanho de JSON/notas. O PV tem leitura defensiva na UI, sem representar validação das regras oficiais.
- O cliente guarda sessão conforme o SDK; proteção contra XSS e dependências continua relevante. Não foram encontrados segredos reais no frontend rastreado; não houve auditoria de credenciais remotas ou histórico completo. Valores VITE_ usados no código entram no bundle: nunca inserir segredo, mesmo com a validação defensiva adicionada.
- Faltam políticas/fluxos de retenção, exportação, exclusão e recuperação. Excluir conta do jogador preserva a instância órfã para o mestre; isso é tratamento de integridade, não política completa de privacidade. Excluir a conta do mestre/campanha continua tendo cascatas.
- Sem limites de produto/rate limiting próprios, operações autenticadas podem consumir recursos; configurar limites de Auth e planejar controles antes de exposição pública.
- Regras de licenciamento foram lidas como contexto do repositório; esta auditoria não valida juridicamente as afirmações do PDF nem o uso futuro de catálogos.

## 8. Preparar o próximo passo no Supabase

**Antes da primeira configuração**, usar a versão corrigida completa de 001_initial.sql em projeto vazio. Ela não é idempotente. Nenhuma aplicação dessa migração foi realizada nesta auditoria. Se a versão anterior já tiver sido aplicada, não reexecutar 001: preparar migração incremental após conferir o estado e os dados existentes.

1. Habilitar Email Auth e confirmação por e-mail; configurar entrega/SMTP para o ambiente de teste quando necessário.
2. Configurar Site URL e Redirect URLs. Desenvolvimento: origem exata em uso (localhost:5173 ou 127.0.0.1:5173) com retorno permitido para /auth e query next; seguir o wildcard de desenvolvimento do README. Produção: domínio HTTPS e allowlist específica.
3. Preencher somente URL e chave publicável/anon em .env.local, que está ignorado pelo Git; reiniciar Vite. Configurar as mesmas variáveis públicas no build Vercel e reconstruir após mudanças.
4. Manter private fora dos schemas expostos; conferir RLS e privilégios efetivos das seis tabelas e das funções. Não habilitar acesso público às tabelas.
5. Não criar buckets públicos nem ativar canais Realtime como parte desta base; políticas dessas capacidades ainda não existem.
6. Usar contas de teste separadas para um mestre A, um mestre B, dois jogadores e anon, com duas campanhas e navegadores isolados. Não são necessárias credenciais reais para revisar este repositório.

Roteiro de aceite pendente: cadastrar/confirmar/entrar/sair/renovar sessão; criar/editar/excluir original; gerar convite válido/expirado/revogado/esgotado; ingressar com original próprio compatível e rejeitar alheio/incompatível; tentar ingresso simultâneo pelo último uso e por dois links; verificar contador e rollback; editar a cópia como mestre e confirmar original intacto; excluir original sem excluir cópia; consultar fichas de outro jogador/campanha e tentar UPDATE/INSERT forjados por REST; tentar mudar IDs, propriedade, campanha, origem e contador; confirmar que jogador não recebe NPCs nem convites; verificar instância órfã após exclusão de conta de teste. Conferir também ACLs de TRUNCATE sem executar truncamento destrutivo.

## 9. Próxima etapa recomendada

Validar primeiro esta fatia de Auth → original → convite → cópia → edição pelo mestre com Supabase de teste e testes negativos de autorização. Só após esse aceite, registrar a reconciliação da arquitetura/roadmap com a baseline e planejar a próxima entrega pequena de ficha, permissões e histórico. A versão 0.1 estabilizada não equivale à primeira mesa funcional completa do Documento Mestre.

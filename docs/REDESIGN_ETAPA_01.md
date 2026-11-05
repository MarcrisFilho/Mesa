# Etapa 01 — MESA Dark Occult

## Identidade e execução

Redesign exclusivamente visual: base monocromática grafite, tipografia Inter com fallback de sistema, bordas discretas, raios de 2–4 px e botões primários claros. CSS anterior foi substituído por um único sistema centralizado em src/styles.css; não foram adicionadas dependências. Google Fonts permanece uma dependência externa opcional, com fallback local.

A logo fornecida em public/assets/branding/mesa-logo.png foi inspecionada e integrada pelo componente Brand, com proporção preservada, sem filtros, recortes ou alterações do arquivo. O arquivo já estava presente como mudança preexistente não rastreada no início desta tarefa. O símbolo separado de favicon não foi fornecido; index.html reserva o caminho em comentário, sem link quebrado ou símbolo inventado.

## Telas e componentes

Login: formulário minimalista com logo; mesmos handlers de autenticação, sessão e erros. Primeiro acesso recebe o sistema visual compartilhado, sem alteração na troca de senha. Shell: navegação direta Personagens/Campanhas, indicação ativa e ação de sair disponível no celular. Campanhas de jogadores continuam acessíveis na seção de participações existente; não foram criadas rotas fictícias para Criações/Ameaças.

Bibliotecas: grade compacta, busca local por nome nos dados já carregados, quantidade de resultados, acesso direto e fallbacks neutros. Removidos estatísticas decorativas, frase de preenchimento e painéis redundantes. Campanha: nome, sinopse, participantes disponíveis, fichas, convites e entidades existentes. Ficha pessoal: identidade e descrição/histórico em formulário de registro, com contexto do original separado da instância de campanha. Convites, modal, avisos e tela de configuração usam a mesma base visual.

Não há campos estruturados existentes para retrato/classe/capa no fluxo atual: não foram inventados dados, uploads ou identificação de mestres alheios. Os fallbacks indicam ausência de mídia. O nome do mestre da biblioteca administrativa é obtido da própria conta, cuja propriedade já é filtrada pela consulta existente. Não há controles de editar/excluir campanha/entidade novos; preservados os controles que a versão atual implementa.

Brand, Spinner, Empty, Tag, SectionHeading e Modal foram reaproveitados. ElementTag e os tokens para Morte/Sangue/Conhecimento/Energia/Medo foram preparados sem aplicar uma afinidade arbitrária aos registros. Morte tem marcador e borda dupla, diferenciando-se também por forma. São interpretações próprias, não cores oficiais. Não foram criadas abas de ficha sem funcionalidade.

## Arquivos desta etapa

- src/styles.css: sistema de tokens e componentes responsivos consolidado.
- src/components/UI.jsx: logo e ElementTag.
- src/components/Shell.jsx: organização visual da navegação e skip link.
- src/pages/AuthPage.jsx: composição e textos da tela de login.
- src/pages/Dashboard.jsx: bibliotecas e busca local.
- src/pages/CampaignPage.jsx: resumo compacto e hierarquia.
- src/pages/CharacterPage.jsx: organização da ficha existente.
- src/pages/InvitePage.jsx: textos objetivos.
- index.html: título, theme-color e reserva para favicon oficial futuro.
- docs/REDESIGN_ETAPA_01.md: este registro.

Não alterados: AuthContext, App/rotas, cliente Supabase, scripts administrativos, Edge Functions, migrations, RLS, package.json/lockfile e documentos originais de requisitos. Nenhum dado remoto foi consultado/gravado nesta tarefa. Não houve commit, push ou deploy.

## Verificação e limitações

npm run build passou, mantendo aviso de chunk JavaScript >500 kB; npm test passou com 20 testes existentes; git diff --check passou. Importações/JSX validados pelo build. A integração de autenticação foi preservada por revisão do diff e testes locais, sem comprovar novamente o serviço publicado.

Navegador local: login renderizado em desktop, logo carregada e sem erros de console capturados. Para inspecionar páginas internas sem usar credenciais, foi criada uma prévia temporária fora do repositório, servida somente em loopback com aviso explícito de dados fictícios. Essa prévia substitui consultas por fixtures e impede gravações: não é uma sessão Supabase real nem entra no build de produção.

Na prévia isolada foram conferidos biblioteca de jogador, busca sem resultados, biblioteca de administrador, campanha de mestre e ficha pessoal. A ficha em viewport de 360 px apresentou largura de conteúdo igual à largura disponível, sem overflow horizontal, com logo carregada. Essas verificações provam apresentação com fixtures, não permissões ou operações reais. Não foram executados login real, CRUD remoto, troca de senha real nem testes em Vercel/contas publicadas. Ainda cabe aceite com sete contas reais, tablet físico, leitor de tela, modal com entidades reais e seus fluxos de salvamento.

Responsividade usa grade fluida e reorganiza navegação, formulários e ações sem ocultar operações essenciais. Foco visível, contraste neutro, movimento reduzido e o comportamento acessível existente do diálogo foram preservados. Tokens e componentes permitem expansão futura; nenhuma funcionalidade futura foi apresentada como disponível.

# Autenticação privada — implantação e validação

> Atualização de 21/12/2026: recuperação de senha. **Por e-mail:** o login tem "Esqueci minha senha"; a pessoa digita o usuário e a Edge Function `private-auth` (ação `recover`) resolve o e-mail atual da conta e chama `resetPasswordForEmail` com `redirectTo` = origem autorizada + `/redefinir-senha`. Como os e-mails são apelidos do Gmail do proprietário, o link sempre chega na caixa dele; ele abre o link (ou o encaminha ao amigo) e quem abrir cria a senha nova em `/redefinir-senha`. Resposta igual para conta existente, inexistente ou bloqueada; limite de 3 pedidos por usuário em 15 minutos, além dos limites do Auth. A troca pelo link muda o hash, então o trigger marca a senha como definitiva. **Pelo admin:** em **Contas e senhas** (`/contas`, menu da conta) o admin define uma senha temporária para outra conta (ações `list-accounts` e `admin-reset-password`, só admin ativo com senha definitiva, 30 por 15 minutos, recusa a própria conta, usa `auth.admin.updateUserById` e depois grava `must_change_password=true`). Sem migração nova. Requisitos no painel do Supabase antes de usar o e-mail: `https://<domínio>/redefinir-senha` na lista de Redirect URLs, e um SMTP próprio (por exemplo Gmail com senha de app, grátis) se o SMTP padrão recusar os apelidos ou atingir o limite de envio.

> Atualização de 08/12/2026: foram acrescentadas duas contas para o Claude testar o site, `mestre.claude` (master) e `jogador.claude` (player), totalizando nove. Nenhuma migração ou Edge Function muda: o login consulta `managed_accounts` e o banco não limita a quantidade. Para criá-las, o proprietário executa `npm run accounts:provision` na própria máquina. O script cria só as contas ausentes, pede a senha temporária de cada nova conta e confere o login delas. As sete contas existentes não são alteradas e, desde esta data, o `--apply` não pede mais a senha atual delas (use `accounts:validate -- --check-logins` para isso). Onde este documento diz "sete contas", leia "contas oficiais".

> Atualização da Etapa 02 (05/11/2026): o proprietário informou publicação e sete contas funcionando, com 001/002/003 aplicadas manualmente. A 003 removeu o trigger mesa_managed_creation e sua função require_managed_creation; as descrições abaixo desse trigger e do provisionamento pendente são históricas. Não reexecutar migrations nem provisionar novamente. Hook, signup desativado no serviço e managed_accounts continuam essenciais. A inspeção de catálogo/histórico e o próximo procedimento seguro estão em [FUNDACAO_ETAPA_02.md](FUNDACAO_ETAPA_02.md). Nenhum fluxo de Auth foi alterado nesta etapa.

Data: 05/11/2026. Estado remoto informado pelo proprietário: 001 e 002 aplicadas, Custom Access Token Hook ativado, cadastro público desabilitado, CLI autenticada e projeto vinculado. Não é necessário repetir login/link nem executar migrations novamente. Edge Function ainda não publicada e sete contas ainda não provisionadas, segundo esse estado informado.

Esta adaptação usa aliases + de um Gmail pessoal. Não executou operações remotas nem verificou credenciais reais. Migrations 001/002 e permissões permanecem inalteradas; não foi necessária uma 003. As demais alterações locais preexistentes do projeto foram preservadas.

## Arquitetura e limites de confiança

A tela inicial e /auth oferecem somente username/senha. A Edge Function `private-auth` resolve username para o e-mail atual em auth.users com credencial administrativa, mas autentica com `signInWithPassword` usando um cliente Auth público. Ela devolve somente access_token/refresh_token; o SDK do navegador usa setSession, persistência e renovação normais do Supabase. Não existe banco de senhas paralelo.

`managed_accounts` associa o UUID Auth a username, nome exibido, role, active e must_change_password. O cliente só lê sua própria linha, sem UPDATE. Roles nunca vêm de user_metadata nem do parâmetro modo da URL. Admin/master podem administrar somente campanhas próprias; player não pode criar/editar/excluir campanhas. Mestres também podem manter biblioteca pessoal. Não há troca de papel na interface, apenas acesso às bibliotecas autorizadas.

As políticas RESTRICTIVE exigem conta cadastrada, ativa e senha definitiva nas seis tabelas existentes. O bloqueio vale nas consultas com tokens já emitidos; helpers/RPCs também verificam a conta. O frontend atualiza o estado ao focar a janela e a cada minuto, mas a segurança não depende dessa atualização visual. O hook `mesa_access_token_hook`, já ativado pelo proprietário, impede emissão/renovação de tokens de contas bloqueadas ou não provisionadas, inclusive pelo endpoint Auth direto.

A migração 002 originalmente bloqueava a criação pública por um trigger que exigia marcador em app_metadata. A migração 003 removeu esse trigger para permitir o provisionamento administrativo; por isso, **signup deve permanecer desabilitado no Dashboard do Supabase**. O hook permite a sessão temporária para trocar senha; o banco nega dados de jogo enquanto a troca estiver pendente. A conclusão da troca é feita por trigger ao mudar encrypted_password em auth.users, não por uma flag enviada pelo navegador. Nenhuma senha em claro é guardada por estas tabelas ou scripts; quem armazena o hash é Supabase Auth.

A Edge Function valida JWT com Auth.getUser na troca de senha, exige conta ativa e envia current_password/password ao endpoint oficial Auth. Nunca usa senha administrativa para trocar a senha de um jogador. CORS é uma allowlist exata. O endpoint de login é pré-sessão e tem verify_jwt=false; isso não torna as RPCs de diretório/limite públicas. Elas têm EXECUTE só para service_role.

Limites persistentes/atômicos: 10 requisições por username em 15 minutos, mais 120 globais no mesmo intervalo (inclui requisições de troca/entradas malformadas). Chaves de bucket por username/UUID usam HMAC com segredo exclusivo do backend. Também são contadas tentativas com nomes inexistentes. Se o banco de limites falhar, o endpoint nega acesso. Não depende de headers de IP que o cliente possa falsificar. Os limites podem causar negação temporária por abuso; proteger o endpoint e configurar limites nativos do Auth antes de exposição pública. Não há garantia de tempo de resposta constante, embora nomes ausentes/bloqueados também façam uma chamada ao Auth e recebam a mesma mensagem de credenciais inválidas.

## Contas oficiais planejadas

| Nome exibido | Username | Papel |
| --- | --- | --- |
| Mestre Marcris | mestre.marcris | admin |
| Mestre Carlos | mestre.carlos | master |
| Jogador Marcris | jogador.marcris | player |
| Jogador Carlos | jogador.carlos | player |
| Jogador João | jogador.joao | player |
| Jogador Scalabrine | jogador.scalabrine | player |
| Jogador Matheus | jogador.matheus | player |
| Mestre Claude | mestre.claude | master |
| Jogador Claude | jogador.claude | player |

São sete UUIDs Auth independentes. O normalizador aceita, por exemplo, `Jogador João` e `JOGADOR.JOAO` como `jogador.joao`. O banco só aceita o identificador ASCII em minúsculas, com UNIQUE, e mantém o nome exibido com acentuação. Contas mestre/jogador de uma mesma pessoa não compartilham fichas. Esta tabela é um plano, não comprovação de criação remota.

## Migração e dados existentes

Aplicar **somente** `supabase/migrations/002_private_auth.sql` ao banco que já possui 001. Não executar nem editar retroativamente 001. A nova migração usa transação, CREATE IF NOT EXISTS, CREATE OR REPLACE e DROP POLICY/TRIGGER IF EXISTS. Foi reaplicada em teste local sem apagar dados. Não é uma ferramenta para reconciliar esquemas remotos arbitrariamente alterados; conferir o esquema antes de aplicar.

Ela acrescenta tabela de contas, buckets privados, funções, triggers e restrições de acesso; substitui políticas/implementações necessárias e reaplica grants mínimos. Não cria contas nem atribui automaticamente permissões a contas legadas. Usuários antigos sem managed_accounts ficam sem acesso, mas seus UUIDs, personagens e campanhas permanecem intactos. O original continua separado da instância de campanha.

Se houver dados ligados a uma conta Auth que deva ser reutilizada, faça uma associação administrativa explícita do UUID existente ao username correto, após conferir a identidade com o proprietário. Não copiar propriedade entre contas nem substituir usuários automaticamente. A aplicação continua usando os mesmos IDs de personagens/campanhas e links de convite. Uma campanha legada de um player não se torna administrável por esse player: um operador precisa revisar esse vínculo. Faça backup antes da migração e reserve uma janela de manutenção, pois o acesso ficará suspenso até provisionar as contas.

## Gmail base e geração dos aliases

Não é necessário comprar domínio. Defina `MESA_ADMIN_EMAIL` exclusivamente no ambiente administrativo ou em `.env.admin.local`, ignorado pelo Git. O valor deve ser o Gmail pessoal base do proprietário, sem tag + e sem nome de exibição. Não colocar o endereço em VITE_, na documentação, em comandos com valores literais ou no Git. A Edge Function **não recebe esse endereço**.

O gerador preserva os pontos do endereço-base, normaliza caixa e adiciona `+mesa-` seguido do username com pontos substituídos por hífens. A sintaxe é validada localmente: somente @gmail.com, sem espaços internos, pontos consecutivos/nas extremidades, tags existentes ou caracteres incompatíveis. Endereço já marcado com + é recusado para evitar perda silenciosa de parte do identificador. Há limite de comprimento do local-part resultante. Essa validação não comprova existência ou controle da caixa Gmail.

São sete identificadores pretendidos no Supabase, sete senhas e sete UUIDs Auth. Os aliases **não são sete contas Google**, nem caixas postais independentes: todas as mensagens chegam à mesma caixa do proprietário. O roteamento do Gmail não prova como o Supabase tratará cada identidade.

`AUTH_IDENTITY_DOMAIN` e `MESA_IDENTITY_DOMAIN` foram removidos do código e não são mais necessários. A resolução real do login continua usando exclusivamente o diretório autorizado no banco e o e-mail atual do UUID Auth. E-mail enviado pelo cliente não é usado para escolher uma identidade. Para nomes inexistentes/bloqueados a função usa uma sentinela aleatória no domínio reservado .invalid, apenas para a tentativa que será negada; não cria essa identidade nem presume que ela seja aceita para provisionamento. O sucesso ainda exige username/conta ativa correspondentes no banco.

## Variáveis e arquivos locais

Copiar `.env.admin.example` para `.env.admin.local` e preencher no editor local. O modelo versionado contém apenas placeholders. Não executar comandos que imprimam o conteúdo desse arquivo. A CLI administrativa usa Node 22+ e lê esse arquivo automaticamente nos scripts de validação/provisionamento.

| Local | Variáveis |
| --- | --- |
| Script local, .env.admin.local | SUPABASE_URL; MESA_ADMIN_EMAIL; SUPABASE_SECRET_KEY **ou** SUPABASE_SERVICE_ROLE_KEY legada; SUPABASE_PUBLISHABLE_KEY **ou** SUPABASE_ANON_KEY legada para verificar login |
| Frontend, .env.local / Vercel build | VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (publicável/anon somente) |
| Edge, secrets definidos pelo proprietário | ALLOWED_ORIGINS (origens exatas separadas por vírgula) e LOGIN_RATE_SECRET (aleatório, pelo menos 32 bytes) |
| Edge, credenciais injetadas pelo Supabase | SUPABASE_URL; SUPABASE_SECRET_KEYS e SUPABASE_PUBLISHABLE_KEYS (JSON com entrada default), ou SUPABASE_SERVICE_ROLE_KEY e SUPABASE_ANON_KEY legadas |

O resolvedor também suporta variáveis singulares SUPABASE_SECRET_KEY/SUPABASE_PUBLISHABLE_KEY no backend administrativo. Prioridade: singular, coleção JSON/default, legada. Configuração JSON inválida falha fechada. Não deixar placeholders ativos enquanto tenta usar outra opção. As credenciais modernas ficam no header apikey; o adaptador remove seu uso indevido como Bearer, preservando o JWT real de usuário. Segredos administrativos nunca são devolvidos pelo endpoint.

Não enviar `.env.admin.local` ao serviço de secrets: contém Gmail pessoal e credenciais locais. Para os dois secrets customizados da Edge, criar separadamente `.env.functions.local` (também ignorado) com ALLOWED_ORIGINS e LOGIN_RATE_SECRET. Não é necessário Gmail base ou domínio na Edge. Conferir no Dashboard a disponibilidade das credenciais injetadas; não tentar sobrescrever automaticamente variáveis reservadas SUPABASE_.

`supabase/.temp/` também está ignorado para preservar o estado local gerado pelo CLI fora do Git. Não houve leitura/impressão de credenciais desses arquivos nesta tarefa.

## Preparação, publicação e provisionamento controlado

A CLI já está autenticada e vinculada. Os comandos abaixo são instruções para o proprietário, **não foram executados remotamente nesta adaptação**. Confirmar o projeto selecionado antes de qualquer operação. Não rodar db push ou reaplicar 001/002 para esta mudança.

1. Preencher `.env.admin.local` com o Gmail base, chaves do projeto e URL. Usar senhas temporárias **fortes, diferentes para cada conta**, com pelo menos 12 caracteres e até 72 bytes. Manter política de senha do Auth em 12 ou mais; não é necessário enfraquecê-la. Senhas entram somente no terminal TTY, sem eco, com confirmação. Não usar senha do Gmail como senha das contas MESA.
2. Conferir o plano offline, sem rede ou impressão de e-mails: `npm run accounts:plan`. Para validar também a sintaxe do Gmail do arquivo local, usar `node --env-file=.env.admin.local scripts/provision-accounts.mjs` (continua offline, não imprime aliases).
3. Se o proprietário autorizar uma consulta remota, rodar `npm run accounts:validate`. Este modo usa somente listUsers e SELECT de managed_accounts, não cria usuários nem sessões nem pede senha. Identidades ausentes resultam em verificação incompleta e exit code 1; isso é esperado antes do provisionamento e não comprova compatibilidade.
4. Preparar os secrets customizados no arquivo local separado. Quando autorizar configuração/publicação, executar no projeto já vinculado:

```bash
supabase secrets set --env-file .env.functions.local
supabase functions deploy private-auth
```

Não há comandos de login/link. O config.toml já define verify_jwt=false, pois login é pré-sessão; troca de senha valida JWT com Auth.getUser e as RPCs de diretório/limite não são públicas. Não registrar bodies de login ou tokens em logs. Não enviar chaves administrativas para o frontend.

5. Após autorização explícita para **criar as sete contas oficiais e conferir seus logins**, executar:

```bash
npm run accounts:provision
```

O script inclui --apply --verify-aliases: essas flags constituem autorização operacional ao executar manualmente o comando; o agente não deve executá-lo sem autorização do proprietário. Equivalente explícito:

```bash
node --env-file=.env.admin.local scripts/provision-accounts.mjs --apply --verify-aliases
```

O fluxo não cria usuários de teste descartáveis/permanentes. Ele provisiona somente as sete contas oficiais ausentes, verificando uma por vez antes de avançar. Portanto a validação de escrita e o provisionamento oficial são uma operação controlada conjunta. Não existe um teste de criação invisível ou sem efeito: para comprovar aceitação pelo Auth é necessário criar a identidade oficial ou usar um projeto separado de teste autorizado.

6. A validação faz preflight de todas as sete identidades e associações antes da primeira escrita. Usa createUser com email_confirm=true e marcador administrativo; exige retorno com e-mail exato, UUID novo em relação aos usuários anteriores e marcador correto. Confere getUserById, associação no banco e login com senha usando cliente público, confirmando também getUser. Após o teste, encerra **somente a sessão local da verificação**, sem derrubar outras sessões do jogador. Senhas, e-mails, chaves e tokens não são impressos.
7. Se o servidor normalizar/remover tags, reutilizar UUID ou retornar outra identidade, o script interrompe imediatamente, sem avançar nas demais contas, excluir ou corrigir usuários automaticamente. Falha também em conflito de role, nome, marcador ou vínculo preexistente. Contas já existentes não têm senha, permissões ou bloqueio sobrescritos; as senhas atuais são solicitadas apenas para conferir login. Conta bloqueada não pode passar na verificação de login.
8. Auth e banco não compartilham uma transação nesta operação. Uma falha pode deixar contas oficiais parcialmente criadas/associadas; o script não as apaga. Conferir estado no Dashboard antes de reexecutar. Usuário criado com e-mail exato e marcador correto, mas ainda sem associação, pode ter o vínculo concluído na reexecução com o mesmo UUID. Conta sem associação não recebe token com o hook ativo; conta com senha temporária não acessa dados de jogo. Não executar provisionamentos concorrentes.
9. Para revalidar as sete contas já provisionadas sem criar usuários, mas **gerando sessões de verificação autorizadas**, executar:

```bash
npm run accounts:validate -- --check-logins
```

Cada senha atual é informada com entrada oculta. O modo não troca senhas nem limpa a flag de primeiro acesso. Distinguir essa prova do login direto Auth da prova ponta a ponta pela Edge Function/React.

Se aliases não forem aceitos como identidades distintas, interromper e informar a resposta administrativa ao proprietário por canal privado, sem logs de credenciais. Uma alternativa sem domínio próprio é usar endereços pessoais individuais reais dos sete usuários. Essa alternativa exige aprovação e associação explícita aos UUIDs corretos; não é implementada automaticamente e não muda a arquitetura Auth/RLS.

## Primeiro login e aceite remoto

Após publicar a função, configurar as variáveis públicas no frontend e reiniciar/reconstruir. Em navegadores isolados, entrar com um dos usernames da tabela e sua senha temporária individual; o jogador não informa Gmail. O sistema deve exigir senha pessoal nova antes de mostrar personagens/campanhas. Atualizar a página para conferir sessão e sair para conferir logout. Repetir para os sete usernames e comparar o nome/permissão esperados. Mestre Marcris é admin; Mestre Carlos é master; os cinco jogadores não administram campanhas.

Conferir no ambiente real: acesso negado às tabelas durante primeiro acesso; senha antiga recusada após troca; original preservado ao mestre editar cópia; bloqueio impede acesso com token anterior e emissão/refresh; CORS permite apenas origens configuradas; erro de credenciais é uniforme e rate limit permanece ativo. Cadastro público e hook já configurados devem continuar assim. A aceitação pelo Gmail, ausência de envio de e-mail no primeiro acesso, login pela Edge e React, renovação de sessão e troca de senha ainda dependem desse aceite real.

## Riscos da caixa central e migração futura

Os aliases são identificadores, não segredos: quem conhece um pode inferir o Gmail base. O usuário autenticado pode encontrar seu próprio e-mail interno na sessão padrão do Supabase. Não prometer ocultação do endereço perante os membros do grupo. O endereço não é exposto por um diretório público irrestrito nem incluído no bundle por esta implementação.

Qualquer recuperação, confirmação ou aviso enviado a um alias chega ao proprietário. Quem comprometer a caixa Gmail poderá comprometer a recuperação de todas as contas. Proteger a conta Google com MFA, manter acesso restrito, não compartilhar sua senha e revisar encaminhamentos. Não habilitar recuperação pública por e-mail sem revisar esse risco; o MESA continua sem esse fluxo público. Rate limiting da Edge não substitui os limites do Auth direto. Testes de criação/login reais produzem eventos administrativos de Auth; não registrar bodies nem colocar dados pessoais em logs da aplicação.

Para migrar futuramente para e-mails individuais: obter autorização, conferir o UUID/username e a posse do novo endereço, usar a API Auth Admin oficial para atualizar o e-mail **no mesmo UUID**, aplicar a política de confirmação apropriada e retestar login/recuperação. Não excluir/recriar usuários nem mover fichas. A Edge já resolve o e-mail atual a partir do UUID e não depende de fórmula Gmail. O provisionador de aliases interromperá ao encontrar endereços diferentes dos esperados; não usá-lo para reverter uma migração futura de identidades.

## Controle administrativo e recuperação

Mestre Marcris tem role admin; Mestre Carlos não tem permissão administrativa. A RPC `admin_set_mesa_account(p_user_id,p_role,p_active,p_require_password)` exige sessão de admin ativo com senha definitiva, não permite alterar a própria autorização e só altera contas previamente provisionadas. Pode bloquear/desbloquear, definir papel ou exigir nova troca, mas não limpar a exigência de troca manualmente. Um UUID precisa ser conhecido por via administrativa; não há diretório público nem tela administrativa nova.

O proprietário também pode operar pelo Dashboard/SQL Editor com acesso administrativo. Consultar IDs em managed_accounts, revisar nomes e atualizar somente a conta pretendida. Para recuperação de senha, usar API administrativa oficial por ferramenta local com entrada oculta; após o reset administrativo, marcar must_change_password=true na conta correspondente **antes de reabrir o acesso**, pois qualquer mudança real do hash aciona o trigger de conclusão. Não existe recuperação pública por e-mail nesta entrega. Tratar também revogação de sessões em incidentes. O hook bloqueia novas emissões de tokens; RLS bloqueia dados mesmo antes do vencimento de tokens existentes. Serviços futuros precisam fazer a mesma checagem, sem depender só do JWT.

## Verificações desta adaptação

`npm test`: 20 testes locais passaram, incluindo geração e exclusividade dos aliases, base inválida/já marcada, normalização de username, conflitos antes/depois de criar, falha parcial recuperável, UUID incorreto no login, reexecução sem sobrescrita, compatibilidade de chaves e testes existentes de RLS/primeiro acesso em PGlite. Fixtures são fictícias e não fizeram chamadas de rede.

Também executados: npm run build, plano offline, validação sintática Deno e revisão do diff. O build mantém aviso de bundle >500 kB. Não há script de lint. O teste de PostgreSQL usa schema Auth mínimo local; não equivale ao serviço Auth remoto. A interface React não foi alterada nesta adaptação.

Não executados: accounts:validate remoto, accounts:provision, configuração de secrets, deploy ou migrations remotas. A compatibilidade real dos sete aliases, login, troca de senha e persistência/renovação de sessão permanecem pendentes. O estado remoto informado no início foi fornecido pelo proprietário, não reconferido por acesso remoto nesta tarefa.

## Arquivos desta adaptação

Alterados: scripts/provision-accounts.mjs; supabase/functions/private-auth/handler.js e index.ts; .env.admin.example; .gitignore; package.json (comandos administrativos); tests/private-auth.test.mjs; docs/AUTH_PRIVADA.md; README.md.

Adicionados: scripts/lib/gmail-aliases.mjs, managed-provisioning.mjs e secret-prompt.mjs (entrada oculta extraída do provisionador existente); supabase/functions/_shared/keys.js; tests/gmail-aliases.test.mjs. Não há novas dependências nem migração 003. Migrations 001/002, regras de jogo, frontend e permissões existentes foram preservados nesta adaptação.

## Referências da implementação

[Supabase createUser](https://supabase.com/docs/reference/javascript/auth-admin-createuser), [password-based Auth/current_password](https://supabase.com/docs/guides/auth/passwords), [Auth Hooks e seus planos](https://supabase.com/docs/guides/auth/auth-hooks), [Custom Access Token Hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook). O hook escolhido está disponível em Free/Pro segundo a documentação consultada; não depende do Password Verification Hook de planos superiores.

A entrega de e-mails + é descrita no [blog oficial do Gmail](https://gmail.googleblog.com/2008/03/2-hidden-ways-to-get-more-from-your.html); isso não certifica a aceitação pelo Supabase. Para formatos modernos de credenciais, consultar [migração oficial de API keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys).

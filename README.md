# MESA 🎲 — base privada

Plataforma de RPG online para um grupo fechado, com React, Vite, JavaScript, Bootstrap e Supabase Auth/PostgreSQL. Personagens pessoais, campanhas, convites e instâncias de fichas; ficha interativa e integração de retratos privados. O tabletop possui implementação local de cenas, mapas, tokens, passagens e combate com confirmação do mestre. A ativação remota e tokens inteligentes permanecem pendentes.

## Configuração da autenticação

Siga **[AUTH_PRIVADA.md](docs/AUTH_PRIVADA.md)**: arquitetura, contas oficiais (sete do grupo e duas de teste do Claude), variáveis, migração incremental, publicação da Edge Function, provisionamento interativo e testes pendentes.

**As migrações 001, 002 e 003 já foram aplicadas manualmente pelo proprietário. Não as reexecute nem altere retroativamente.** O proprietário informou que a publicação e as sete contas estão funcionando. A identificação interna usa aliases + de um Gmail pessoal configurado apenas no ambiente administrativo. Não repetir provisionamento/login/link da CLI.

A [fundação da Etapa 02](docs/FUNDACAO_ETAPA_02.md) está aplicada, incluindo contratos versionados, Criações, instâncias e imagens privadas. O histórico remoto registra `001`, `002`, `003` e `20261105120000`. A [Etapa 03](docs/FICHA_ETAPA_03.md) entrega o editor compartilhado de fichas, com validação local e homologação real pendente.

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

## Publicação de migrações Supabase

1. Versione toda mudança SQL em `supabase/migrations`. Use uma versão nova para corrigir arquivos publicados e preserve os arquivos anteriores. Uma execução manual excepcional exige registrar o arquivo exato, projeto, resultado, evidência e reconciliação da versão antes da próxima publicação.
2. Defina o projeto de destino, as versões autorizadas em ordem e as dependências de SQL, Edge Functions e frontend. Preserve o deploy estável, exporte o histórico e o esquema relevante com acesso restrito e prepare o rollback antes de alterar o ambiente.
3. Compare o histórico com a cadeia local e faça um dry run antes de qualquer `db push`. Pare se houver versão inesperada, arquivo alterado ou lacuna de histórico. Um código de saída 0 comprova a execução do dry run. A lista precisa coincidir com as versões aprovadas.
4. Para reconciliar versões, compare efeitos sobreviventes e backfills por arquivo. `migration repair` altera somente o histórico. A execução exige autorização específica e prova individual para cada versão. Uma reconciliação de dados confirmada usa procedimento próprio.
5. Depois de autorizado, publique banco, Edge Functions e frontend na ordem de dependência registrada. Valide o estado intermediário com o frontend estável e registre o novo estado do ambiente.

Com Supabase CLI 3.4.0, defina `MESA_SUPABASE_REF` para o destino aprovado. Os comandos abaixo fazem parte de uma janela de pré-publicação autorizada.

```powershell
npx --yes supabase@3.4.0 migration list --remote=$env:MESA_SUPABASE_REF
npx --yes supabase@3.4.0 db push --remote=$env:MESA_SUPABASE_REF --dry-run --skip-vault
```

É viável automatizar a comparação das versões no terminal ou num job manual, usando o JSON da CLI e uma lista explícita no plano de cada release. A verificação deve falhar se o projeto, as versões, a ordem ou a leitura forem inesperados. Ela deve usar acesso de leitura, executar apenas sob demanda e encerrar antes de qualquer escrita. Pode ser integrada à infraestrutura existente, sem sondagem contínua e sem serviço pago. A aprovação humana continua necessária para divergências e reparações históricas.

O [relatório de reconciliação](docs/arquivo/RELATORIO_RECONCILIACAO_MIGRACOES.md) documenta o bloqueio atual. As referências de etapas antigas abaixo descrevem o que mudou e as dependências, sob as regras de publicação acima. [Guia de migrações do Supabase](https://supabase.com/docs/guides/deployment/database-migrations) · [Referência da CLI](https://supabase.com/docs/reference/cli/supabase-migration-list)

## Escopo e documentação

A ficha oferece identidade, atributos, perícias, recursos, combate, inventário, habilidades, rituais, condições e evolução. Cálculos comunitários são opcionais e identificados; regras oficiais completas ainda não foram verificadas. Campanhas e convites permanecem disponíveis. Veja [entrega, limitações e roteiro de teste](docs/FICHA_ETAPA_03.md). O [complemento da Etapa 03](docs/REFINAMENTO_ETAPA_03.md) acrescenta perícias compactas, rolagens locais reais e criação guiada com origem conectada.

O Documento Mestre em docs continua sendo a referência do produto completo, preservada. Mudanças de escopo ficam em [DECISOES.md](docs/DECISOES.md). [AUDITORIA_0.1.md](docs/AUDITORIA_0.1.md) registra a auditoria anterior à autenticação privada; suas instruções antigas de cadastro/instalação são substituídas por AUTH_PRIVADA.md. Consultar também [LICENCIAMENTO.md](LICENCIAMENTO.md) antes de incorporar conteúdo dos livros.

## Criações personalizadas

A biblioteca de [Criações](docs/CRIACOES_ETAPA_04.md) possui editores por categoria, imagens privadas e pedidos de compartilhamento. O relatório registra os limites e a homologação real pendente.
## Etapa 05 — efeitos

O motor local de efeitos, sua precedência, integrações e limites estão documentados em [docs/EFEITOS_ETAPA_05.md](docs/EFEITOS_ETAPA_05.md). Os resultados derivados não substituem valores-base; a homologação com Supabase real permanece pendente.

## Etapa 06 — rolagens

O motor de dados, a Edge Function e a migration de histórico estão preparados localmente. Consulte [docs/DADOS_ETAPA_06.md](docs/DADOS_ETAPA_06.md) antes de implantar: as rolagens registradas dependem da nova migration e do deploy da função.

## Etapa 07 — ações e recursos

As barras de PV, PE e SAN e a operação atômica de delta foram preparadas localmente. [docs/ACOES_ETAPA_07.md](docs/ACOES_ETAPA_07.md) registra a migration e a Edge Function pendentes, os limites e as ações de jogo ainda não concluídas.

## Etapa 08 — progressão

A sequência padrão de NEX (5% a 95%, depois 99%) e o fluxo de prévia/confirmação estão preparados localmente. Veja [docs/PROGRESSAO_ETAPA_08.md](docs/PROGRESSAO_ETAPA_08.md) para limites das regras verificadas e dependências de implantação.

## Etapa 09 — Central do Mestre

A Central reúne participantes, fichas vinculadas, NPCs, criaturas, sessões, pistas, encontros e histórico autorizado. A migração, as permissões, os testes locais e as dependências de implantação estão em [docs/CENTRAL_DO_MESTRE_ETAPA_09.md](docs/CENTRAL_DO_MESTRE_ETAPA_09.md). Nenhuma migração foi aplicada ao Supabase remoto.

## Etapa 10 — auditoria e estabilização

[docs/AUDITORIA_ETAPA_10.md](docs/AUDITORIA_ETAPA_10.md) registra o inventário, as correções, a migração incremental de recursos e as pendências antes do tabletop. As verificações desta etapa são locais; o histórico remoto posterior à fundação, as Edge Functions e o Storage precisam de conferência no projeto Supabase pelo proprietário antes do aceite de produção. Não aplicar migrações ou publicar funções automaticamente.

## Etapa 11 — tabletop

[docs/TABLETOP_ETAPA_11.md](docs/TABLETOP_ETAPA_11.md) descreve a implementação local, o fluxo de combate confirmado pelo mestre, as limitações e a ordem de ativação. Segundo o proprietário, a migração 10 foi aplicada manualmente; isso não foi verificado nesta etapa. A migração 11 e as funções desta etapa não foram aplicadas ou publicadas remotamente.

## Exclusão definitiva de campanhas

Após a Etapa 11, a exclusão de campanhas com dados preserva cada ficha de jogador como nova ficha pessoal e remove os registros e arquivos exclusivos em fases retomáveis. Veja [EXCLUSAO_CAMPANHAS.md](docs/EXCLUSAO_CAMPANHAS.md) para o plano, limites e implantação manual. O proprietário informou posteriormente que as migrações 1–11 e as Edge Functions anteriores já foram aplicadas; esta correção incremental permanece apenas local até implantação e homologação próprias.

## Combate V2

Planeje encontros em **Central do Mestre → Combate** e execute-os em **Tabletop → Combate**. O encontro aceita 2 a 4 equipes. Preencha todas antes de iniciar. Personagens com vínculos legados precisam ser reconciliados para entrar no catálogo. NPCs e criaturas têm compartilhamento individual no editor. A ocultação do token vinculado também protege o participante durante a sessão.

- `campaign_encounters` guarda o encontro, estado, revisão e datas. `encounter_teams` guarda as equipes. `encounter_participants` referencia as fichas originais, guarda as iniciativas e pode vincular um token existente. As criaturas guardam PV e condições por ocorrência, sem copiar a ficha ou o retrato. Os registros anteriores continuam disponíveis para consulta pela Central.
- As gravações passam por RPCs restritas ao mestre. O índice parcial e a reserva temporária de início impedem encontros e rolagens concorrentes. A Edge Function usa a regra da ficha e persiste os dados rolados em lote. As iniciativas digitadas pelo mestre são salvas enquanto ele preenche a ordem.
- Jogadores acompanham uma projeção com participantes autorizados. Retratos seguem as políticas de Storage do MESA. O Tabletop recebe atualizações de ciclo de vida e de cartões em um canal por campanha. PV, PE e SAN de personagens vinculados vêm de `tabletop_team_status`. Os valores recebidos atualizam os cartões diretamente. Uma reconexão confere o estado no servidor.

A ordem desta etapa é [20261207120000_encounter_combat_v2.sql](supabase/migrations/20261207120000_encounter_combat_v2.sql) após a cadeia até `20261206120000_media_maintenance_rpc.sql`, seguida de `dice-roll` e frontend. Consulte [Publicação de migrações Supabase](#publicação-de-migrações-supabase) para decidir o que ainda precisa ser aplicado no destino.

## Personalização de equipamentos

Abra **Personalizar equipamento** nas configurações do Inventário ou do card de ataque. As abas de Modificações e Maldições mostram a categoria, os espaços e os efeitos antes da confirmação. Armas com Calibre Grosso precisam de um pacote compatível selecionado. Marque um dia de uso nas maldições Vitalidade e Esforço Adicional quando a condição for cumprida. A Função Adicional é configurada pelo mestre.

Energética, Antielemento e os demais efeitos ligados a um ataque têm ação própria no card. A rolagem e o gasto de PE ficam vinculados ao mesmo comando. Antielemento pode usar a Defesa revelada ou uma rolagem auxiliar depois de o mestre confirmar o acerto. A mesa controla condições, duração narrativa, aplicação de dano a alvos, repetições de testes e o Preço da Maldição.

### Publicação manual

Na publicação original da etapa, a [migração de personalização](supabase/migrations/20261210120000_equipment_customization.sql) sucede `20261209120000_encounter_identity_visibility.sql`. As duas Edges da etapa, `game-action` e `dice-roll`, vêm depois do SQL e antes do frontend. Em cada release, siga a [verificação de histórico](#publicação-de-migrações-supabase) e publique somente os componentes que o plano exige. O aceite funcional usa ficha vinculada, arma personalizada, uma ação de PE e um item que altera o máximo de PV ou PE, com status visível e oculto.

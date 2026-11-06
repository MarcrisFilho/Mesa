# Etapa 03 — ficha interativa (validação local em 05/11/2026)

> Atualização: o [complemento da Etapa 03](REFINAMENTO_ETAPA_03.md) substitui as descrições abaixo sobre a interface de perícias e ausência de rolagens. Consulte-o para criação conectada, motor de origem e validações mais recentes.

## Entrega e arquitetura

Editor compartilhado entre personagem pessoal e instância de campanha, com três regiões responsivas: identidade/retrato/atributos/recursos, perícias e painéis por abas. React/Vite, Bootstrap e Supabase foram preservados. O Documento Mestre não foi alterado. Não houve commit, push, deploy ou migração remota.

Implementados: edição de identidade, classe, origem, trilha, patente, afinidade, cinco atributos, 28 perícias básicas e perícias personalizadas, PV/PE/Sanidade e recursos adicionais; combate manual, ataques, condições, descrição, progressão e histórico de escolhas. Inventário, habilidades e rituais usam content_instances, com cadastro manual simples ou associação de Criação autorizada. Quantidade, equipamento, estado e notas são editáveis; cada item tem seu próprio salvamento. Efeitos e snapshots são preservados, sem motor universal de aplicação.

## Arquivos

- src/App.jsx: rota de ficha da campanha.
- src/pages/CharacterPage.jsx: carregamento e autorização da tela compartilhada.
- src/pages/CampaignPage.jsx: links para consulta/edição substituem o modal reduzido.
- src/components/character/: CharacterSheet, IdentityPanel, ResourceTracker, SkillsTable, DetailPanels, ContentPanel, CharacterPortrait, ContentImage, Fields e CSS próprio.
- src/domain/character-sheet.js: adaptação legada e preparação do salvamento.
- src/domain/rules/registry.js e character-calculations.js: referências versionadas e funções puras.
- src/lib/character-repository.js e portrait-storage.js: persistência condicional e imagens privadas.
- tests/character-sheet.test.mjs, tests/foundation.test.mjs: cálculos, preservação, falhas, concorrência e PostgreSQL local.
- tests/fixtures/character-preview.jsx e scripts/preview-character-sheet.mjs: prévia explicitamente fictícia, isolada do Supabase.
- README.md e este relatório: estado atual e procedimentos.

Contratos v1, migrações 001–004, Auth, Edge Function, dependências e lockfile permaneceram inalterados.

## Regras e fontes

A [ficha pública da Jambô](https://jamboeditora.com.br/wp-content/uploads/2023/07/Ordem-Paranormal-Ficha-de-Personagem-Editavel-2.pdf) fundamenta os nomes/atributos das 28 perícias e Defesa = 10 + AGI + proteção/outros. Na interface, proteção/outros é um ajuste explícito; equipar um item não aplica seu bônus automaticamente.

As fórmulas de recursos usam uma referência opcional identificada como **comunitária, sem certificação oficial**, versão community-base-2026-11, baseada na [Caixinha Quântica](https://caixinhaquantica.com/ficha-ordem-paranormal). A revisão exata do livro não foi verificada. Nada ativa essa referência silenciosamente em fichas existentes.

Para n = NEX/5, entre 5% e 95%, o cálculo escolhido é início + (n−1) × ganho + n × atributo + ajuste. Sanidade não usa atributo:

| Classe | PV: início/ganho/atributo | PE: início/ganho/atributo | SAN: início/ganho |
| --- | --- | --- | --- |
| Combatente | 20 / 4 / VIG | 2 / 2 / PRE | 12 / 3 |
| Especialista | 16 / 3 / VIG | 3 / 3 / PRE | 16 / 4 |
| Ocultista | 12 / 2 / VIG | 4 / 4 / PRE | 20 / 5 |

Treinamento opcional comunitário: 0/5/10/15; total = treino + bônus-base + ajuste − penalidade. O atributo não é somado como bônus numérico ao total da perícia. Não há rolagem.

Permanecem pendentes de verificação oficial: revisão/erratas, retroatividade de atributos, NEX 0/99, suplementos, progressão por nível, benefícios de classe/origem/trilha, poderes e exceções. Nesses casos, usar máximo manual ou fórmula personalizada explícita. Testes de aritmética não certificam regras oficiais. O cálculo mostra suas parcelas e nunca recupera automaticamente valores atuais; limitar ao máximo exige opção explícita.

## Compatibilidade e salvamento

Fichas v1 são clonadas preservando campos permitidos. Fichas legadas exigem confirmação de conversão; o JSON original inteiro fica em modules.legacy_backup, fragmentado sem romper Unicode, e pode ser restaurado pelo adaptador. Formatos desconhecidos ou legados acima do limite conservador são recusados para edição, permitindo exportação. A adaptação não escreve no banco ao abrir a tela.

Preferências ficam em modules.mesa_editor_v1; ajustes e configurações em módulos por atributo, perícia, combate, condição e recurso. O esquema v1 não foi ampliado. O histórico registra alterações relevantes de progressão, sem conceder benefícios automaticamente.

Updates/deletes filtram id e revision e exigem retorno confirmado. Conflitos e falhas mantêm o rascunho, mostram erro e oferecem recarga/exportação da ficha. O histórico local permite desfazer até 20 edições. Itens mantêm rascunhos ao trocar abas ou salvar outro item; recarga de itens pede confirmação. Avisos cobrem fechamento e links internos quando há ficha ou item alterado. Não há armazenamento offline: encerramento forçado, botão Voltar do navegador e navegação programática ainda podem perder alterações. Exportar rascunho cobre a ficha, não os rascunhos individuais dos itens. Cadastro manual ainda não adicionado também não é persistido.

## Imagens e permissões

Retratos aceitam PNG/JPEG/WebP até 5 MiB, verificam assinatura, limitam dimensões e são reprocessados no navegador para WebP até 1600 px. Preview é local. Reserva em media_assets precede upload privado, sem sobrescrita. URLs assinadas expiram em 60 segundos e são renovadas. Selecionar um retrato só vincula a ficha após salvar. Retratos anteriores são preservados; remoção exige desvincular e salvar antes. Falhas incertas podem deixar reservas/objetos para revisão manual. Validação no frontend não substitui limites/RLS no servidor.

Imagens das Criações mostram a imagem atual autorizada do modelo; a mecânica permanece congelada no snapshot. Não há cópia automática dessas imagens.

O dono edita seu personagem pessoal. Na campanha, o mestre proprietário edita a instância; jogador consulta os dados autorizados. Admin não recebe acesso universal: também precisa ser proprietário. O servidor continua sendo a autoridade via RLS; filtros/controles da interface não são barreira de segurança. Editar instância não atualiza o original.

## Verificação e limites

- npm test: **54 testes aprovados**, zero falhas. Inclui PostgreSQL local PGlite com modelo de Auth/Storage, testes de contratos, isolamento, cópias, revisão, cálculos e adaptadores de serviço simulados.
- npm run build: aprovado; aviso de bundle JS acima de 500 kB (aproximadamente 595 kB, 174 kB gzip).
- npm run dev -- --host 127.0.0.1: servidor iniciou em 523 ms; encerrado após a verificação.
- git diff --check: aprovado. Revisados diff e arquivos novos; migrações, contratos, Auth e dependências não foram alterados. Busca estática nos novos módulos não encontrou chaves administrativas nem execução dinâmica de código.
- Não existe script de lint.
- Navegador com fixture identificada: edição/salvamento e recarga em memória; conflito e falha simulados preservam atributo editado; desfazer restaura valor; consulta desabilita edição. Sem overflow horizontal observado na largura móvel de 360 px; composição de três regiões inspecionada no desktop. Isto não comprova persistência Supabase, autorização real ou acessibilidade completa.
- Leitura remota anterior confirmou histórico 001–004 reconciliado e bucket mesa-images privado com 5 MiB e três MIME permitidos. Não foram executadas escritas remotas nesta etapa.
- Teste real de Storage foi expressamente adiado pelo proprietário. Upload, substituição, remoção, renovação de sessão e operações entre contas no serviço real continuam pendentes. A autenticação não foi alterada; os testes locais existentes passaram, mas não houve novo login real.

## Roteiro local e implantação posterior

1. Executar npm ci, npm test e npm run build. Usar npm run dev para a aplicação normal, com variáveis públicas conforme .env.example. Nunca usar service_role no frontend.
2. Para testar sem serviço/credenciais: node scripts/preview-character-sheet.mjs. Abrir http://127.0.0.1:5177; cenários ?readonly, ?conflict e ?fail. A prévia não lê .env, não chama Supabase e reinicia os dados fictícios ao recarregar a página inteira. Encerrar com Ctrl+C.
3. Revisar diff e publicar somente após autorização. Não é necessária migração 005: a entrega usa a fundação 004 existente. Não reaplicar 001–004, reprovisionar contas ou republicar Auth.
4. Em ambiente autorizado, validar com duas contas e duas campanhas: original pessoal, cópia independente, jogador somente leitura na cópia, mestre proprietário, acesso cruzado negado e concorrência em duas abas. Reabrir a página para conferir persistência real.
5. Com imagem real autorizada, validar upload, URL assinada, substituição, desvinculação/remoção e acesso negado a outra conta. Não usar a fixture como evidência dessa aprovação.

Próxima etapa objetiva: homologação real desses fluxos e confirmação da versão das regras antes de habilitar cálculos como oficiais. Editor completo de Criações, automação de efeitos, Realtime, tabletop e tokens continuam fora desta entrega.

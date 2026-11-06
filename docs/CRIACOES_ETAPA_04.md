# Etapa 04 — Criações personalizadas

Estado: implementação local em 06/11/2026. Documento Mestre (22 páginas) lido por extração de texto; há alguns caracteres substituídos no PDF, sem impedir a leitura dos requisitos principais. Consultadas FUNDACAO_ETAPA_02.md, FICHA_ETAPA_03.md, REFINAMENTO_ETAPA_03.md, contratos v1, migração 004, políticas RLS e componentes de imagem/ficha. O Documento Mestre não foi alterado.

## Implementação

A rota `/criacoes` apresenta biblioteca compacta, busca, filtros de tipo/elemento/escopo, escolha dos dez tipos e pedidos de compartilhamento. `/criacoes/:id` abre o editor. O acesso passa por RequireAuth. A biblioteca é consultada pelo cliente autenticado; o conjunto visível é definido pelo RLS. A interface usa a paleta atual do MESA e etiquetas elementais existentes.

Documentos `creation` v1 são validados antes do salvamento. Editores dispõem de informações básicas, campos específicos e um painel recolhido “Configurações mecânicas”. Armas usam dano estruturado `{count,sides,modifier}`. Rituais guardam círculo, custo, execução, alvo e variações. Poderes/habilidades guardam ativação, duração, custo, limitações e pré-requisitos textuais; maldições/modificações guardam aplicação, compatibilidade e efeitos declarativos. Equipamentos/itens têm categoria, peso e espaços/usos. NPCs/criaturas usam o mapa de atributos, perícias, recursos, combate, ataques e módulos do contrato de ficha. Campo de origem opcional usa referência versionada. Não há catálogo oficial obrigatório.

O editor avançado cria efeitos no contrato v1 com fonte, alvo, operação, valor ou dados, bônus, gatilho, duração, condição, prioridade, acumulação e ativação. Esses efeitos são **armazenados**, sem aplicação automática. Nomes/chaves de alvo são editáveis para não impor catálogo fechado, mas continuam sujeitos ao pattern do contrato no salvamento. Nenhum código do usuário é executado.

Edição usa `id` + `revision`; retorno vazio informa conflito sem apagar o rascunho. Duplicação cria documento independente. A exclusão exige retirada prévia de imagens vinculadas; instâncias têm snapshots independentes e as FKs preservam o snapshot quando a origem é excluída. Pedidos `creation_shares` capturam snapshot/revisão pelo trigger; somente o mestre da campanha aprova/rejeita e incorpora uma cópia via `source_share_id`. O original pessoal permanece com o jogador. NPC/criatura de campanha guarda notas reservadas em `entity_secrets`, fora do documento compartilhado. Visibilidade `private`/`campaign` usa RLS.

Imagem: seleção/preview, sanitização no navegador, reserva em `media_assets`, upload privado em `mesa-images`, URL assinada de 60 s com renovação e remoção Storage antes do metadado. MIME PNG/JPEG/WebP e limite 5 MiB. Falha incerta de upload mantém reserva para conferência. O arquivo anterior não é sobrescrito. Remover a Criação é bloqueado enquanto houver imagem registrada. Não há base64 ou chave administrativa no frontend.

A ficha existente já associa modelos autorizados a `content_instances` em inventário, habilidades e rituais; o trigger captura um snapshot imutável. Outras associações e aplicação de maldições/modificações a instâncias dependem da próxima etapa mecânica e não foram simuladas.

## Limites atuais

Os contratos v1 não dão campos dedicados para toda opção narrativa mencionada no pedido (por exemplo, nome de variação de ritual, dano modificado estruturado, aplicação de efeito por equipamento ou visibilidade granular de partes de um NPC). Esses detalhes ficam em descrições/efeitos compatíveis ou continuam pendentes; não foram inseridas propriedades arbitrárias em mecânicas estritas. A lista não exibe um resumo mecânico diferente para todos os dez tipos. Imagens antigas podem exigir limpeza manual se uma requisição de Storage tiver resultado incerto. A criação de modelo com resposta de rede perdida exige recarga antes de repetir para evitar duplicação. O aviso de saída cobre fechamento da página; outras navegações do aplicativo ainda podem perder o rascunho local.

O histórico de revisão é protegido no update; aprovação de share usa `status='pending'` como pré-condição, pois `creation_shares` não possui coluna revision. A query da biblioteca não pagina o resultado; nenhum limite artificial de quantidade foi imposto na interface, mas bibliotecas grandes poderão precisar paginação.

## Validação e implantação

Testes locais: `npm test` passa contratos, Auth/RLS em PGlite, criação de documentos dos dez tipos, dados estruturados, duplicação e revisão via adaptador. `npm run build` passa; permanece o aviso de chunk JS >500 kB. `git diff --check` foi executado. A migração 004 foi inspecionada e não alterada. **Não é necessária migração 005 para esta entrega.** Não houve escrita remota, reexecução de migrações, commit, push ou deploy.

A validação com contas reais ainda deve cobrir: criar/editar cada tipo, Storage, troca de imagem, pedido do jogador, aprovação e incorporação pelo mestre, acesso negado entre contas/campanhas, segredos, snapshots em fichas e retomada após falha. Testes locais de PGlite/modelos não certificam permissões nem upload no Supabase remoto. O usuário já havia escolhido deixar o teste real de Storage pendente. Para implantação posterior: revisar este diff, executar os três comandos de validação, homologar em ambiente autorizado e só então publicar frontend. Não reaplicar 001–004 nem provisionar novamente as contas.

Arquivos: `src/pages/CreationsPage.jsx`, `.css`; componentes em `src/components/creations/`; `src/domain/creations.js`; `src/lib/creation-repository.js`, `creation-images.js`; rotas em `src/App.jsx`, navegação em `src/components/Shell.jsx`; `tests/creations.test.mjs`; este relatório e README.

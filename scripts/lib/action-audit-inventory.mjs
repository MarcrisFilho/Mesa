// Roteiros da solicitação e superfícies adicionais encontradas no repositório.
const modules = [
  [
    'Autenticação e navegação',
    'src/context/AuthContext.jsx;src/pages/AuthPage.jsx;src/pages/PasswordPage.jsx;src/App.jsx;src/components/Shell.jsx',
    'sessão, navegação e autorização',
    `
auth-abrir-o-site|Abrir o site
auth-login|Login
auth-logout|Logout
auth-atualizar-a-pagina|Atualizar a página
auth-restore|Restaurar sessão
auth-trocar-conta|Trocar conta
auth-abrir-dashboard|Abrir dashboard
auth-retornar-ao-dashboard|Retornar ao dashboard
auth-abrir-menu|Abrir menu
auth-fechar-menu|Fechar menu
auth-abrir-configuracoes|Abrir configurações
auth-alterar-configuracoes-locais|Alterar configurações locais
auth-alterar-tema-se-disponivel|Alterar tema, se disponível
auth-recuperar-foco|Recuperar foco
auth-reconnect|Reconectar internet
auth-idle|Permanecer com o site aberto sem interações
auth-validate|Validar conta autenticada
auth-refresh-de-sessao-auth|Refresh de sessão/Auth
auth-trocar-senha-obrigatoria|Trocar senha obrigatória
auth-abrir-link-direto-rota-invalida|Abrir link direto/rota inválida
auth-retornar-a-convite-apos-login|Retornar a convite após login
`,
  ],
  [
    'Biblioteca de personagens',
    'src/pages/Dashboard.jsx;src/lib/mesa-queries.js;src/lib/character-repository.js;src/components/character/CharacterCreator.jsx',
    'lista, ficha, CRUD e vínculo',
    `
library-open|Abrir biblioteca
library-carregar-personagens|Carregar personagens
library-abrir-personagem|Abrir personagem
library-fechar-personagem|Fechar personagem
library-create|Criar personagem
library-duplicar-personagem-se-disponivel|Duplicar personagem, se disponível
library-editar-personagem|Editar personagem
library-excluir-personagem|Excluir personagem
library-alterar-retrato|Alterar retrato
library-alterar-tokens|Alterar tokens
library-carregar-galerias|Carregar galerias
library-entrar-em-uma-campanha|Entrar em uma campanha
library-atribuir-ficha-existente|Atribuir ficha existente
campaign-entities|Hidratar elenco vinculado
library-reconciliar-vinculo-legado|Reconciliar vínculo legado
library-baixar-backup-local-de-vinculo|Baixar backup local de vínculo
library-inicializar-personagem-assistente|Inicializar personagem (assistente)
library-previa-do-assistente-de-criacao|Prévia do assistente de criação
`,
  ],
  [
    'Ficha de personagem',
    'src/pages/CharacterPage.jsx;src/components/character/CharacterSheet.jsx;src/lib/sheet-write-coordinator.js',
    'estado local, autosave, comandos e revisões',
    `
sheet-open|Abrir ficha
sheet-fechar-ficha|Fechar ficha
sheet-reopen|Reabrir ficha
sheet-alternar-abas|Alternar abas
sheet-alterar-nome|Alterar nome
sheet-alterar-descricao|Alterar descrição
sheet-alterar-atributos|Alterar atributos
sheet-alterar-pericias|Alterar perícias
sheet-pv|Alterar PV
sheet-pe|Alterar PE
sheet-san|Alterar SAN
sheet-alterar-pd-quando-aplicavel|Alterar PD, quando aplicável
sheet-utilizar-botoes-de-incremento-e-decremento|Utilizar botões de incremento e decremento
sheet-alterar-defesa|Alterar defesa
sheet-alterar-esquiva|Alterar esquiva
sheet-alterar-bloqueio|Alterar bloqueio
sheet-aplicar-condicao|Aplicar condição
sheet-remover-condicao|Remover condição
sheet-alterar-resistencia|Alterar resistência
sheet-alterar-informacoes-adicionais|Alterar informações adicionais
sheet-autosave|Executar autosave
sheet-salvar-alteracoes-repetidas|Salvar alterações repetidas
sheet-alternar-estados-de-token|Alternar estados de token
sheet-realizar-evolucao-de-nex|Realizar evolução de NEX
sheet-exportar-rascunho|Exportar rascunho
sheet-recarregar-apos-conflito-de-revisao|Recarregar após conflito de revisão
sheet-restaurar-efeitos-passivos|Restaurar efeitos passivos
`,
  ],
  [
    'Inventário e equipamentos',
    'src/components/character/ContentPanel.jsx;src/lib/character-repository.js;src/lib/mesa-queries.js;supabase/functions/game-action/equipment.js',
    'instâncias, catálogos e comandos de equipamento',
    `
inventory-open|Abrir inventário
inventory-add|Adicionar item
inventory-remove|Remover item
inventory-alterar-quantidade|Alterar quantidade
inventory-equipar-arma|Equipar arma
inventory-desequipar-arma|Desequipar arma
inventory-alterar-arma-empunhada|Alterar arma empunhada
inventory-adicionar-protecao|Adicionar proteção
inventory-adicionar-municao|Adicionar munição
inventory-consumir-municao|Consumir munição
inventory-aplicar-modificacao|Aplicar modificação
inventory-remover-modificacao|Remover modificação
inventory-aplicar-maldicao|Aplicar maldição
inventory-remover-maldicao|Remover maldição
inventory-abrir-descricao-de-item|Abrir descrição de item
inventory-catalog|Consultar catálogo
inventory-pesquisar-catalogo|Pesquisar catálogo
inventory-filtrar-catalogo|Filtrar catálogo
inventory-realizar-ataque|Realizar ataque
inventory-calcular-dano|Calcular dano
inventory-modification-catalog|Consultar catálogo de modificações
inventory-ajustar-carregamento|Ajustar carregamento
inventory-consultar-outras-propriedades-de-arma|Consultar outras propriedades de arma
`,
  ],
  [
    'Rituais e habilidades',
    'src/components/character/CharacterSheet.jsx;src/components/character/NexEvolutionModal.jsx;supabase/functions/dice-roll/handler.js;supabase/functions/character-progression/handler.js',
    'catálogos, cálculo, rolagem e progressão',
    `
ritual-abrir-aba-de-rituais|Abrir aba de rituais
ritual-adicionar-ritual|Adicionar ritual
ritual-remover-ritual|Remover ritual
ritual-abrir-descricao|Abrir descrição
ritual-rolar-teste-de-ritual|Rolar teste de ritual
ritual-rolar-dano|Rolar dano
ritual-consumir-pe|Consumir PE
ritual-adicionar-habilidade|Adicionar habilidade
ritual-consultar-habilidade|Consultar habilidade
ritual-alterar-afinidade|Alterar afinidade
ritual-consultar-origens|Consultar origens
ritual-consultar-classes|Consultar classes
ritual-catalog|Consultar catálogo de rituais
ability-catalog|Consultar catálogo de habilidades
origin-catalog|Consultar catálogo de origens
ritual-confirmar-progressao-nex|Confirmar progressão NEX
`,
  ],
  [
    'Campanhas',
    'src/pages/CampaignPage.jsx;src/pages/CampaignDeletionPage.jsx;src/lib/campaign-invite.js;supabase/functions/campaign-deletion/handler.js',
    'campanha, vínculos, convites e exclusão',
    `
campaign-abrir-biblioteca|Abrir biblioteca
campaign-criar-campanha|Criar campanha
campaign-open|Abrir campanha
campaign-editar-campanha|Editar campanha
campaign-alterar-capa|Alterar capa
campaign-convidar-jogador|Convidar jogador
campaign-aceitar-convite|Aceitar convite
campaign-remover-jogador|Remover jogador
campaign-atribuir-personagem|Atribuir personagem
campaign-roster|Consultar participantes
campaign-excluir-campanha|Excluir campanha
campaign-retornar-personagem-a-biblioteca|Retornar personagem à biblioteca
campaign-abrir-central-do-mestre|Abrir Central do Mestre
campaign-busca-de-destinatario-de-convite|Busca de destinatário de convite
campaign-revogar-ou-reativar-convite|Revogar ou reativar convite
campaign-copiar-link-do-convite|Copiar link do convite
campaign-remover-ficha-vinculada|Remover ficha vinculada
campaign-planejar-sessao|Planejar sessão
campaign-iniciar-sessao|Iniciar sessão
campaign-concluir-sessao|Concluir sessão
campaign-editar-resumo-de-sessao|Editar resumo de sessão
campaign-editar-anotacao-secreta|Editar anotação secreta
campaign-consultar-historico-de-eventos-de-campanha|Consultar histórico de eventos de campanha
campaign-consultar-historico-de-acoes-de-campanha|Consultar histórico de ações de campanha
campaign-consultar-estado-de-exclusao|Consultar estado de exclusão
campaign-retomar-ou-cancelar-exclusao-de-campanha|Retomar ou cancelar exclusão de campanha
`,
  ],
  [
    'NPCs e criaturas',
    'src/components/npcs/NarrativeNpcPanel.jsx;src/components/npcs/FullNpcPanel.jsx;src/components/creatures/CreatureSheet.jsx',
    'entidades, mídias e permissões',
    `
npc-criar-npc|Criar NPC
npc-abrir-ficha-de-npc|Abrir ficha de NPC
npc-editar-npc|Editar NPC
npc-atribuir-ficha-existente|Atribuir ficha existente
npc-alterar-retrato|Alterar retrato
npc-alterar-tokens|Alterar tokens
npc-criar-criatura|Criar criatura
npc-editar-criatura|Editar criatura
npc-adicionar-criatura-ao-combate|Adicionar criatura ao combate
npc-excluir-npc|Excluir NPC
npc-excluir-criatura|Excluir criatura
npc-compartilhar-identidade|Compartilhar identidade
npc-ocultar-identidade|Ocultar identidade
npc-revelar-status|Revelar status
npc-ocultar-status|Ocultar status
npc-abrir-editor-de-npc-narrativo|Abrir editor de NPC narrativo
npc-copiar-ficha-pessoal-como-npc-completo|Copiar ficha pessoal como NPC completo
npc-gerenciar-instancia-de-criatura|Gerenciar instância de criatura
npc-adicionar-retrato-de-criatura|Adicionar retrato de criatura
`,
  ],
  [
    'Tabletop',
    'src/pages/TabletopPage.jsx;src/components/tabletop/TabletopWorld.jsx;src/lib/tabletop-scene-sync.js;src/lib/tabletop-token-motion.js',
    'cena, mapa, tokens e gestos',
    `
tabletop-open|Abrir Tabletop
tabletop-close|Fechar Tabletop
tabletop-reabrir-tabletop|Reabrir Tabletop
tabletop-active-scene|Carregar cena ativa
tabletop-map|Carregar mapa
tabletop-scene-change|Trocar de cena
tabletop-return-scene|Retornar à cena anterior
tabletop-criar-cena|Criar cena
tabletop-editar-cena|Editar cena
tabletop-excluir-cena|Excluir cena
tabletop-definir-cena-atual|Definir cena atual
tabletop-alterar-mapa|Alterar mapa
tabletop-alterar-zoom|Alterar zoom
tabletop-movimentar-camera|Movimentar câmera
tabletop-selecionar-token|Selecionar token
tabletop-deselecionar-token|Deselecionar token
tabletop-adicionar-token|Adicionar token
tabletop-remover-token|Remover token
tabletop-drag|Arrastar token
tabletop-drop|Soltar token
tabletop-rotate|Rotacionar token
tabletop-resize|Redimensionar token
tabletop-flip|Espelhar token
tabletop-alterar-token-base|Alterar token Base
tabletop-alterar-token-combate|Alterar token Combate
tabletop-alterar-token-caido|Alterar token Caído
tabletop-ocultar-token|Ocultar token
tabletop-revelar-token|Revelar token
tabletop-abrir-opcoes-de-token|Abrir opções de token
tabletop-abrir-seletor-de-tokens|Abrir seletor de tokens
tabletop-abrir-galeria-de-imagens|Abrir galeria de imagens
tabletop-abrir-ficha-flutuante|Abrir ficha flutuante
tabletop-fechar-ficha-flutuante|Fechar ficha flutuante
tabletop-abrir-e-recolher-paineis|Abrir e recolher painéis
tabletop-alterar-pv-pe-e-san-dentro-do-tabletop|Alterar PV, PE e SAN dentro do Tabletop
tabletop-reordenar-cenas|Reordenar cenas
tabletop-duplicar-cena|Duplicar cena
tabletop-trocar-capa-de-cena|Trocar capa de cena
tabletop-limpar-midia-pendente|Limpar mídia pendente
tabletop-gerenciar-token-do-jogador|Gerenciar token do jogador
tabletop-mover-token-ao-soltar-com-conflito|Mover token ao soltar com conflito
tabletop-compartilhar-identidade-de-token|Compartilhar identidade de token
tabletop-selecionar-cena-preparada-como-mestre|Selecionar cena preparada como mestre
`,
  ],
  [
    'Combate',
    'src/components/encounters/EncounterPlanner.jsx;src/components/encounters/useTabletopEncounter.js;src/lib/encounters.js;supabase/migrations/20261207120000_encounter_combat_v2.sql',
    'encontros, iniciativas e cartões',
    `
combat-create|Criar combate
combat-edit|Editar combate
combat-adicionar-equipe|Adicionar equipe
combat-remover-equipe|Remover equipe
combat-adicionar-participante|Adicionar participante
combat-remover-participante|Remover participante
combat-iniciar-combate|Iniciar combate
combat-encerrar-combate|Encerrar combate
combat-open|Abrir painel
combat-fechar-painel|Fechar painel
combat-recolher-equipe|Recolher equipe
combat-expandir-equipe|Expandir equipe
combat-carregar-retratos|Carregar retratos
combat-abrir-ficha-de-participante|Abrir ficha de participante
combat-rolar-iniciativa-de-npc|Rolar iniciativa de NPC
combat-registrar-iniciativa-de-jogador|Registrar iniciativa de jogador
combat-alterar-ordem|Alterar ordem
combat-passar-turno|Passar turno
combat-avancar-rodada|Avançar rodada
combat-aplicar-dano|Aplicar dano
combat-aplicar-cura|Aplicar cura
combat-aplicar-condicao|Aplicar condição
combat-revelar-status|Revelar status
combat-ocultar-status|Ocultar status
combat-compartilhar-identidade|Compartilhar identidade
combat-ocultar-identidade|Ocultar identidade
combat-alterar-arma|Alterar arma
combat-atualizar-participante|Atualizar participante
combat-plan-list|Listar encontros preparados
combat-plan-catalog|Carregar catálogo de participantes
combat-initiative-list|Abrir ordem de iniciativa
combat-editar-pv-e-condicoes-de-criatura|Editar PV e condições de criatura
combat-ler-cartoes-parciais-de-participantes|Ler cartões parciais de participantes
combat-mover-participante-entre-equipes|Mover participante entre equipes
combat-excluir-encontro-preparado|Excluir encontro preparado
`,
  ],
  [
    'Rolagens',
    'src/components/character/DicePanel.jsx;src/components/character/SkillsTable.jsx;src/lib/roll-history.js;supabase/functions/dice-roll/handler.js',
    'rolagem, histórico e eventos',
    `
roll-rolar-atributo|Rolar atributo
roll-skill|Rolar perícia
roll-rolar-ataque|Rolar ataque
roll-rolar-dano|Rolar dano
roll-rolar-critico|Rolar crítico
roll-rolar-ritual|Rolar ritual
roll-manual|Rolar dado manual
roll-exibir-toast|Exibir toast
roll-receive|Receber rolagem de outro usuário
roll-history|Abrir histórico
roll-paginar-historico|Paginar histórico
roll-history-close|Fechar histórico
roll-revalidar-acesso-ao-historico|Revalidar acesso ao histórico
roll-reconectar-historico-apos-perda-de-evento|Reconectar histórico após perda de evento
roll-rolar-iniciativa-individual|Rolar iniciativa individual
roll-rolar-com-consumo-de-recurso|Rolar com consumo de recurso
`,
  ],
  [
    'Pistas, Criações e imagens',
    'src/pages/CreationsPage.jsx;src/pages/CampaignPage.jsx;src/lib/creation-repository.js;src/lib/image-upload.js',
    'Criações, pistas, visibilidade e arquivos',
    `
creation-criar-pista|Criar pista
creation-editar-pista|Editar pista
creation-enviar-imagem|Enviar imagem
creation-revelar-pista|Revelar pista
creation-ocultar-pista|Ocultar pista
creation-abrir-pista|Abrir pista
creation-fechar-pista|Fechar pista
creation-criar-conteudo-personalizado|Criar conteúdo personalizado
creation-editar-conteudo-personalizado|Editar conteúdo personalizado
creation-abrir-conteudo-personalizado|Abrir conteúdo personalizado
creation-carregar-miniatura|Carregar miniatura
creation-ampliar-imagem|Ampliar imagem
creation-substituir-imagem|Substituir imagem
creation-excluir-vinculo-de-imagem|Excluir vínculo de imagem
creation-models|Consultar modelos de Criação
creation-solicitar-compartilhamento-de-criacao|Solicitar compartilhamento de Criação
creation-aprovar-ou-negar-compartilhamento|Aprovar ou negar compartilhamento
creation-criar-instancia-a-partir-de-modelo|Criar instância a partir de modelo
creation-editar-efeito-personalizado|Editar efeito personalizado
creation-editar-segredo-de-criacao|Editar segredo de Criação
creation-excluir-criacao|Excluir Criação
`,
  ],
  [
    'Administração',
    'scripts/provision-accounts.mjs;scripts/maintain-images.mjs;scripts/lib/media-inventory.mjs',
    'CLI e rotinas administrativas',
    `
admin-abrir-ferramentas-administrativas|Abrir ferramentas administrativas
admin-consultar-contas|Consultar contas
admin-criar-conta|Criar conta
admin-alterar-permissoes|Alterar permissões
admin-consultar-registros|Consultar registros
admin-executar-operacoes-de-manutencao|Executar operações de manutenção
admin-listar-midias|Listar mídias
admin-verificar-arquivos-orfaos-sem-excluir|Verificar arquivos órfãos, sem excluir
admin-planejar-contas-por-cli|Planejar contas por CLI
admin-validar-aliases-por-cli|Validar aliases por CLI
admin-redefinir-senha-de-conta-administrada|Redefinir senha de conta administrada
admin-inventariar-midias-por-metadados|Inventariar mídias por metadados
admin-executar-plano-privado-de-manutencao-local|Executar plano privado de manutenção local
admin-inspecionar-diagnosticos-autorizados|Inspecionar diagnósticos autorizados
`,
  ],
]

export const inventory = modules.flatMap(([module, files, scope, entries]) =>
  entries
    .trim()
    .split('\n')
    .map(line => {
      const [id, action] = line.split('|')
      return {id, action, module, files, scope}
    })
)

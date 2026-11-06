# Complemento da Etapa 03 — ficha para uso em sessão

Validação local: 05/11/2026. Este relatório complementa FICHA_ETAPA_03.md e substitui suas descrições da interface de perícias e da ausência de rolagens. Auth, permissões, Storage, contratos v1 e migrações existentes foram preservados.

## 1. Simplificação da ficha

A ficha mantém o tema dark e as regiões de personagem, perícias e conteúdo. Recursos exibem números e ações de uso; edição direta, temporários e cálculos ficam recolhidos. Identidade avançada, origem, defesa, proteções e resistências também são expansíveis. Exportação, recarga e exclusão ficam em “Mais opções”. Cor diferencia recursos, treinamento e resultados; não há decoração ilustrativa nova.

No celular, atalhos fixos levam a Personagem, Perícias e Conteúdo. A criação usa três colunas de atributos em telas pequenas para evitar rolagem horizontal. Animações respeitam prefers-reduced-motion.

## 2. Perícias

Cada linha mostra nome, atributo abreviado, bônus final, indicador de treino e botões de rolar/configurar. Base, treino, bônus manual, penalidades, fontes, observações e efeitos preservados aparecem somente ao expandir. A busca e as configurações da lista permanecem disponíveis. Expansões e rolagens são estado de interface; não alteram o documento salvo por si só.

A origem concede treino +5 às duas perícias selecionadas, sem acumular com um treinamento maior. A concessão é calculada separadamente do treino pessoal: trocar a escolha remove apenas o benefício da origem. Bônus-base antigos e ajustes pessoais permanecem intactos; quem já embutia treinamento num bônus manual deve conferir a decomposição antes de adicionar uma origem mecânica.

## 3. Rolagem e detalhamento

O motor mesa-d20-pool-v1 usa crypto.getRandomValues com rejeição dos valores que causariam viés no módulo 20. Não usa Math.random, resultados fixos ou sequência simulada na aplicação. Os testes unitários podem injetar dados conhecidos para conferir a aritmética; há também teste com a fonte real de aleatoriedade.

Perfil adotado: para atributo inteiro de 1 a 20, rolar essa quantidade de d20 e selecionar o maior; para 0, rolar 2d20 e selecionar o menor. Atributos negativos, fracionários, ausentes ou acima do limite técnico são recusados com mensagem. O atributo determina o número de dados e não é somado novamente ao resultado.

Total = dado selecionado + treinamento + bônus-base + ajuste manual + bônus aplicáveis da origem − penalidade. Condições escritas nos bônus precisam ser ativadas no painel da perícia para aquela situação; não são interpretadas automaticamente. A seleção continua disponível para rolagens seguintes até ser desmarcada, e aparece no detalhamento.

O botão tem animação breve e feedback de rolagem. A última rolagem de cada perícia fica na interface atual. Clicar no resultado abre/recolhe um painel contextual com todos os dados, escolha do maior/menor, atributo, parcelas, fontes e horário. Ele preserva os valores do momento do teste mesmo que a ficha seja editada depois. Recarregar a ficha ou sair da página encerra esse histórico local. Resultados não são gravados no Supabase, transmitidos a outros jogadores nem certificados por um servidor.

A referência comunitária já usada pela etapa anterior também descreve o teste por quantidade de d20 e a distribuição inicial: [Caixinha Quântica](https://caixinhaquantica.com/ficha-ordem-paranormal). A lista e associação de atributos continuam baseadas na [ficha pública da Jambô](https://jamboeditora.com.br/wp-content/uploads/2023/07/Ordem-Paranormal-Ficha-de-Personagem-Editavel-2.pdf). Não foi feita certificação completa de edição, erratas ou exceções oficiais.

## 4. Criação conectada

“Novo personagem” abre cinco passos:

1. Atributos iniciam em 1; distribuir 4 pontos, máximo inicial 3. Uma opção permite reduzir no máximo um atributo a 0, recebendo 1 ponto adicional. Não é possível avançar com distribuição incompleta ou inválida.
2. Origem personalizada com nome, descrição, habilidade e duas perícias distintas. O painel mecânico é opcional e recolhido.
3. Combatente, Especialista e Ocultista aparecem em cartões com ícones e prévia dos recursos calculados a partir dos atributos. O usuário confirma explicitamente o uso dos coeficientes comunitários. O conjunto base/base + suplemento continua selecionável nos detalhes, sem alegar automação das regras de suplemento.
4. Nome, jogador, aparência, personalidade, histórico, objetivo e demais notas.
5. Revisão dos recursos, defesa e perícias de origem, seguida de criação e abertura da ficha pessoal.

Os máximos de PV/PE/SAN usam o motor existente, NEX inicial 5% e coeficientes documentados em FICHA_ETAPA_03.md. Apenas na criação os valores atuais são preenchidos até o máximo; edições posteriores não curam o personagem. Trocar classe/atributos recalcula recursos automáticos; AGI recalcula Defesa; trocar origem/perícias/modificadores recalcula os testes dependentes.

## 5. Origem e dados

modules.origin_v1 guarda descrição, habilidade, duas referências de perícia e configurações explícitas. Os efeitos são uma lista JSON limitada a 10 entradas e 2.000 caracteres, compatível com o campo escalar do contrato v1. Tipos suportados: bônus/penalidade de perícia, bônus em testes de atributo e ajuste de dano corpo a corpo. Valores ficam entre −1000 e 1000. Não há avaliação de código ou fórmulas livres.

Bônus de perícia e de testes de atributo são aplicados automaticamente quando permanentes ou quando o contexto é ativado. Dano corpo a corpo é apresentado como ajuste no combate para somar ao ataque aplicável; ainda não há rolagem de dano ou aplicação automática a todos os ataques. “Mira” pode ser configurada como bônus contextual de Pontaria. Efeitos genéricos antigos são preservados e listados, mas não executados por esse motor restrito.

modules.narrative_v1 guarda jogador/personalidade/objetivo. modules.creation_v1 identifica o perfil e a tentativa de criação. Nenhum campo existente é removido. Configuração nova de origem inválida impede edição com opção de exportar, evitando que um documento malformado derrube a tela.

## 6. Persistência, permissões e concorrência

Supabase continua sendo a fonte principal de dados. Atualizações da ficha usam id + revision como antes. Originais pessoais e cópias de campanha continuam independentes e sujeitos às mesmas políticas. O jogador que consulta uma cópia pode realizar uma rolagem local, sem ganhar permissão de escrita na campanha.

A criação deixa o banco gerar o UUID. Um teste PostgreSQL local detectou e levou à correção de uma tentativa inicial de enviar esse campo sem grant. Após resposta incerta, o rascunho submetido fica congelado e “Conferir criação anterior” apenas consulta o identificador de tentativa em sheet_data. Não repete INSERT automaticamente. Se não encontrar registro, o usuário deve conferir a biblioteca antes de iniciar outra criação; não há promessa de idempotência global entre abas.

Não foi necessária migration 005. Nenhuma migração foi reaplicada ou alterada; não houve acesso de escrita remoto, commit, push ou deploy neste complemento.

## 7. Verificações

- npm test: **65 testes aprovados, zero falhas**. Novos casos cobrem orçamento de atributos, criação completa e inválida, treino sem duplicação, origem permanente/contextual, mudança de atributo/classe, valores atuais preservados, dado maior/menor, decomposição, aleatoriedade real, amostragem sem viés e compatibilidade legada.
- PostgreSQL local PGlite: documento completo do criador inserido com os grants existentes, relido sem perda e invisível a outra conta. A suíte anterior de Auth/RLS/Storage e revisão continua passando.
- Navegador, com fixture explicitamente fictícia e sem Supabase: configuração de perícia abriu/recolheu; rolagem real produziu dados e total explicáveis; detalhe do resultado abriu/recolheu; avanço com atributos incompletos foi recusado; fluxo completo produziu AGI 3, PV 23, PE 3, SAN 12 e Acrobacia +7 (treino +5, origem +2); mudança para Ocultista recalculou máximos sem recuperar atuais; salvar/recarregar na memória da fixture manteve escolhas e bônus.
- Ficha e criação verificadas na largura de 360 px, sem overflow horizontal após corrigir a grade de atributos. Composição desktop inspecionada. Sem erros/warnings de console observados nos cenários percorridos. Não é uma auditoria completa de acessibilidade.
- npm run build: aprovado, com o aviso já existente de chunk JS acima de 500 kB; resultado aproximado de 620 kB (181 kB gzip).
- git diff --check: aprovado. Sem script de lint configurado.

Os testes interativos de expansão/criação foram executados no navegador durante esta revisão; não existe suíte E2E incorporada ao npm test. Persistência real, sessão Auth e Storage no Supabase permanecem pendentes de homologação com contas e arquivos autorizados, conforme decisão anterior do proprietário. Nenhum sucesso da fixture foi tratado como operação remota.

## 8. Arquivos alterados

Criados: src/components/character/CharacterCreator.jsx, OriginEditor.jsx; src/domain/character-creation.js; src/domain/rules/origin.js, skill-roll.js; tests/character-refinement.test.mjs; este relatório.

Atualizados: Dashboard.jsx; CharacterSheet.jsx, SkillsTable.jsx, IdentityPanel.jsx, ResourceTracker.jsx, DetailPanels.jsx e character-sheet.css; character-sheet.js e character-calculations.js; tests/foundation.test.mjs; tests/fixtures/character-preview.jsx; scripts/preview-character-sheet.mjs; README.md e FICHA_ETAPA_03.md.

## 9. Próximos passos e roteiro

Executar npm test e npm run build. Para prévia isolada: node scripts/preview-character-sheet.mjs; abrir http://127.0.0.1:5177 e ?create para o criador. Usar ?readonly, ?conflict e ?fail para os cenários da ficha. Encerrar com Ctrl+C. A fixture não lê credenciais e reinicia seus dados ao recarregar a página inteira.

Homologar criação, recarga, alteração simultânea e isolamento em ambiente autorizado antes de publicar. Continuam futuros: histórico de rolagens no servidor, compartilhamento em tempo real, motor genérico de efeitos, rolagens de ataques/dano, concessões completas de classe/trilha, verificação oficial de todas as regras e tabletop. Publicação depende de autorização posterior.

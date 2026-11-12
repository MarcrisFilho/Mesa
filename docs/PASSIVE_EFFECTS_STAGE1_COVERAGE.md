# MESA — cobertura mecânica após a etapa 1

Levantamento estático do catálogo local. **Total** exige que o efeito mecânico inteiro seja aplicado nas condições verificáveis; **Parcial** significa que ao menos uma parte funciona; **Pendente** significa que o efeito próprio continua manual. Listagem no Inventário, escolha no catálogo e rolagem básica não bastam para classificar efeitos especiais como completos. Não houve homologação no Supabase remoto.

| Grupo | Totalmente automatizado | Parcialmente automatizado | Pendente | Total |
|---|---:|---:|---:|---:|
| Habilidades e poderes | 16 | 28 | 96 | 140 |
| Origens | 2 | 24 | 0 | 26 |
| Itens e equipamentos | 16 | 34 | 66 | 116 |

Os bônus de proteção e acessório só entram com estado equipado e configuração válida. Os ajustes manuais conflitantes suspendem o bônus novo até reconciliação explícita. Fichas antigas não são migradas nem regravadas automaticamente. Os valores atuais de PV/PE/SAN não são alterados por esta camada passiva.

## Habilidades e poderes — 140

| ID oficial | Nome | Estado | Cobertura ou pendência |
|---|---|---|---|
| combatente_classe_ataque_especial | Ataque Especial | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_classe_habilidade_de_trilha | Habilidade de Trilha | Totalmente automatizado | Escolha e concessões nos marcos de NEX; nada do efeito *desta entrada* pendente. Os poderes concedidos são avaliados separadamente abaixo. |
| combatente_classe_poder_de_combatente | Poder de Combatente | Totalmente automatizado | Escolha e registro nos marcos; os efeitos do poder escolhido são avaliados separadamente. |
| combatente_poder_armamento_pesado | Armamento Pesado | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_artista_marcial | Artista Marcial | Parcialmente automatizado | Dado do ataque desarmado cresce com NEX. Pendente: Opção de dano letal e propriedade ágil. |
| combatente_poder_ataque_de_oportunidade | Ataque de Oportunidade | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_combate_defensivo | Combate Defensivo | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_combater_com_duas_armas | Combater com Duas Armas | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_golpe_demolidor | Golpe Demolidor | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_golpe_pesado | Golpe Pesado | Totalmente automatizado | Dado extra nas armas corpo a corpo elegíveis, inclusive na rolagem crítica; nada pendente. |
| combatente_poder_incansavel | Incansável | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_presteza_atletica | Presteza Atlética | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_protecao_pesada | Proteção Pesada | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_reflexos_defensivos | Reflexos Defensivos | Totalmente automatizado | +2 na Defesa e em Fortitude, Reflexos e Vontade; nada pendente. |
| combatente_poder_saque_rapido | Saque Rápido | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_segurar_o_gatilho | Segurar o Gatilho | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_sentido_tatico | Sentido Tático | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_tanque_de_guerra | Tanque de Guerra | Parcialmente automatizado | Defesa +2 com proteção pesada equipada; RD da proteção ainda pendente. |
| combatente_poder_tiro_certeiro | Tiro Certeiro | Parcialmente automatizado | AGI no dano de arma oficial de disparo equipada; exceção da penalidade de alvo em combate ainda pendente. |
| combatente_poder_tiro_de_cobertura | Tiro de Cobertura | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_poder_transcender | Transcender | Parcialmente automatizado | Escolha e registro do poder paranormal. Pendente: Confirmar aplicação integral da perda de ganho de SAN e dos efeitos do poder adquirido. |
| combatente_poder_treinamento_em_pericia | Treinamento em Perícia | Parcialmente automatizado | Escolha oficial sobe dois graus elegíveis. Pendente: A mesma concessão ao adicionar o poder manualmente. |
| combatente_trilha_a_favorita | A Favorita | Totalmente automatizado | Seleção persistida da arma e redução de uma categoria efetiva; nada pendente nesta habilidade. |
| combatente_trilha_ataque_extra | Ataque Extra | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_brecha_na_guarda | Brecha na Guarda | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_cai_dentro | Cai Dentro | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_casca_grossa | Casca Grossa | Parcialmente automatizado | Ganho escalonado de PV na evolução oficial. Pendente: Somar Vigor à RD ao bloquear; aplicação equivalente fora desse fluxo. |
| combatente_trilha_duro_de_matar | Duro de Matar | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_estrategista | Estrategista | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_forca_opressora | Força Opressora | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_iniciativa_aprimorada | Iniciativa Aprimorada | Parcialmente automatizado | +5 em Iniciativa. Pendente: Ação de movimento na primeira rodada. |
| combatente_trilha_inquebravel | Inquebrável | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_inspirar_confianca | Inspirar Confiança | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_maquina_de_matar | Máquina de Matar | Parcialmente automatizado | Redução III, margem +2 e dado extra na arma favorita **corpo a corpo**. Pendente: Dado extra na favorita à distância. |
| combatente_trilha_oficial_comandante | Oficial Comandante | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_potencia_maxima | Potência Máxima | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_revidar | Revidar | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_sempre_alerta | Sempre Alerta | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_surto_de_adrenalina | Surto de Adrenalina | Pendente | Efeito próprio ainda não integrado ao motor. |
| combatente_trilha_tecnica_letal | Técnica Letal | Totalmente automatizado | +2 na margem de ameaça dos ataques corpo a corpo; nada pendente. |
| combatente_trilha_tecnica_secreta | Técnica Secreta | Parcialmente automatizado | Categoria da arma favorita cai para redução II. Pendente: Amplo, Destruidor, custos de PE e ataque contextual. |
| combatente_trilha_tecnica_sublime | Técnica Sublime | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_classe_ecletico | Eclético | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_classe_habilidade_de_trilha | Habilidade de Trilha | Totalmente automatizado | Escolha e concessões nos marcos; poderes concedidos avaliados separadamente. |
| especialista_classe_perito | Perito | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_classe_poder_de_especialista | Poder de Especialista | Totalmente automatizado | Escolha e registro nos marcos; efeitos escolhidos avaliados separadamente. |
| especialista_poder_artista_marcial | Artista Marcial | Parcialmente automatizado | Dado desarmado cresce com NEX. Pendente: Letal e ágil. |
| especialista_poder_balistica_avancada | Balística Avançada | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_conhecimento_aplicado | Conhecimento Aplicado | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_hacker | Hacker | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_maos_rapidas | Mãos Rápidas | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_mochila_de_utilidades | Mochila de Utilidades | Parcialmente automatizado | Item escolhido fica registrado. Pendente: Redução de categoria e de um espaço. |
| especialista_poder_movimento_tatico | Movimento Tático | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_na_trilha_certa | Na Trilha Certa | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_nerd | Nerd | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_ninja_urbano | Ninja Urbano | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_pensamento_agil | Pensamento Ágil | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_perito_em_explosivos | Perito em Explosivos | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_primeira_impressao | Primeira Impressão | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_poder_transcender | Transcender | Parcialmente automatizado | Poder paranormal escolhido e registrado. Pendente: Conferir SAN e efeito integral do poder. |
| especialista_poder_treinamento_em_pericia | Treinamento em Perícia | Parcialmente automatizado | Graus escolhidos sobem na evolução oficial. Pendente: Concessão ao adicionar manualmente. |
| especialista_trilha_assassinar | Assassinar | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_ataque_furtivo | Ataque Furtivo | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_atirar_para_matar | Atirar para Matar | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_discurso_motivador | Discurso Motivador | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_disparo_impactante | Disparo Impactante | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_disparo_letal | Disparo Letal | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_eloquencia | Eloquência | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_equipe_de_trauma | Equipe de Trauma | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_eu_conheco_um_cara | Eu Conheço um Cara | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_gatuno | Gatuno | Parcialmente automatizado | +5 em Atletismo e Crime. Pendente: Movimento escondido sem penalidade. |
| especialista_trilha_improvisar | Improvisar | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_inventario_otimizado | Inventário Otimizado | Parcialmente automatizado | Capacidade usa FOR + INT quando a trilha está identificada. Pendente: Reconhecer a habilidade incluída manualmente sem depender da trilha. |
| especialista_trilha_mira_de_elite | Mira de Elite | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_paramedico | Paramédico | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_preparado_para_tudo | Preparado para Tudo | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_reanimacao | Reanimação | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_remendao | Remendão | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_resgate | Resgate | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_sombra_fugaz | Sombra Fugaz | Pendente | Efeito próprio ainda não integrado ao motor. |
| especialista_trilha_truque_de_mestre | Truque de Mestre | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_classe_escolhido_pelo_outro_lado | Escolhido pelo Outro Lado | Parcialmente automatizado | Novo ritual e círculos são tratados nos avanços. Pendente: Concessão completa dos três rituais iniciais na criação. |
| ocultista_classe_habilidade_de_trilha | Habilidade de Trilha | Totalmente automatizado | Escolha e concessões nos marcos; poderes concedidos avaliados separadamente. |
| ocultista_classe_poder_de_ocultista | Poder de Ocultista | Totalmente automatizado | Escolha e registro nos marcos; efeitos escolhidos avaliados separadamente. |
| ocultista_poder_camuflar_ocultismo | Camuflar Ocultismo | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_criar_selo | Criar Selo | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_envolto_em_misterio | Envolto em Mistério | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_especialista_em_elemento | Especialista em Elemento | Parcialmente automatizado | Elemento escolhido fica registrado. Pendente: +2 na DT dos rituais desse elemento. |
| ocultista_poder_ferramentas_paranormais | Ferramentas Paranormais | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_fluxo_de_poder | Fluxo de Poder | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_guiado_pelo_paranormal | Guiado pelo Paranormal | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_identificacao_paranormal | Identificação Paranormal | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_improvisar_componentes | Improvisar Componentes | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_intuicao_paranormal | Intuição Paranormal | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_mestre_em_elemento | Mestre em Elemento | Parcialmente automatizado | Elemento escolhido fica registrado. Pendente: Redução de 1 PE no custo. |
| ocultista_poder_ritual_potente | Ritual Potente | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_poder_ritual_predileto | Ritual Predileto | Parcialmente automatizado | Ritual escolhido fica registrado. Pendente: Redução acumulável de 1 PE no custo. |
| ocultista_poder_tatuagem_ritualistica | Tatuagem Ritualística | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_abracar_a_dor | Abraçar a Dor | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_absorver_agonia | Absorver Agonia | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_acelerar_ritual | Acelerar Ritual | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_ampliar_ritual | Ampliar Ritual | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_anular_ritual | Anular Ritual | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_canalizar_o_medo | Canalizar o Medo | Totalmente automatizado | Concessão do ritual fixo no marco correspondente; a execução do ritual é outra operação. |
| ocultista_trilha_conhecendo_o_medo | Conhecendo o Medo | Totalmente automatizado | Concessão do ritual fixo; execução do ritual à parte. |
| ocultista_trilha_conjuracao_marcial | Conjuração Marcial | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_gladiador_paranormal | Gladiador Paranormal | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_grimorio_ritualistico | Grimório Ritualístico | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_inabalavel | Inabalável | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_lamina_do_medo | Lâmina do Medo | Totalmente automatizado | Concessão do ritual fixo; execução do ritual à parte. |
| ocultista_trilha_lamina_maldita | Lâmina Maldita | Parcialmente automatizado | Concessão de Amaldiçoar Arma na evolução pertinente. Pendente: Redução de custo ou substituição de Luta/Pontaria por Ocultismo ao atacar. |
| ocultista_trilha_medo_tangivel | Medo Tangível | Totalmente automatizado | Concessão do ritual fixo; execução do ritual à parte. |
| ocultista_trilha_mente_sa | Mente Sã | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_poder_do_flagelo | Poder do Flagelo | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_presenca_do_medo | Presença do Medo | Totalmente automatizado | Concessão do ritual fixo; execução do ritual à parte. |
| ocultista_trilha_presenca_poderosa | Presença Poderosa | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_rituais_eficientes | Rituais Eficientes | Pendente | Efeito próprio ainda não integrado ao motor. |
| ocultista_trilha_saber_ampliado | Saber Ampliado | Totalmente automatizado | Os espaços de escolha de rituais adicionais nos marcos previstos são criados e validados; execução dos rituais à parte. |
| paranormal_conhecimento_expansao_conhecimento | Expansão de Conhecimento | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_conhecimento_percepcao_paranormal | Percepção Paranormal | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_conhecimento_precognicao | Precognição | Parcialmente automatizado | +2 na Defesa e nos testes de resistência. Pendente: Imunidade a desprevenido da Afinidade. |
| paranormal_conhecimento_sensitivo | Sensitivo | Parcialmente automatizado | +5 em Diplomacia, Intimidação e Intuição. Pendente: Penalidade de −2d20 ao oponente na Afinidade. |
| paranormal_conhecimento_visao_oculto | Visão do Oculto | Parcialmente automatizado | +5 em Percepção. Pendente: Visão no escuro e ignorar camuflagem na Afinidade. |
| paranormal_energia_afortunado | Afortunado | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_energia_campo_protetor | Campo Protetor | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_energia_causalidade_fortuita | Causalidade Fortuita | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_energia_golpe_sorte | Golpe de Sorte | Parcialmente automatizado | Margem de ameaça +1. Pendente: Multiplicador crítico +1 da Afinidade. |
| paranormal_energia_manipular_entropia | Manipular Entropia | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_geral_aprender_ritual | Aprender Ritual | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_geral_resistir_elemento | Resistir a <Elemento> | Parcialmente automatizado | Resistência 10 ao elemento escolhido; valor 20 de Afinidade ainda pendente. |
| paranormal_morte_encarar_morte | Encarar a Morte | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_morte_escapar_morte | Escapar da Morte | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_morte_potencial_aprimorado | Potencial Aprimorado | Parcialmente automatizado | PE máximo por patamar de 5% com reconciliação; Afinidade e concessão do atual ainda pendentes. |
| paranormal_morte_potencial_reaproveitado | Potencial Reaproveitado | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_morte_surto_temporal | Surto Temporal | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_sangue_anatomia_insana | Anatomia Insana | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_sangue_arma_sangue | Arma de Sangue | Pendente | Efeito próprio ainda não integrado ao motor. |
| paranormal_sangue_sangue_ferro | Sangue de Ferro | Parcialmente automatizado | PV máximo por patamar de 5% com reconciliação; Fortitude, imunidades de Afinidade e concessão do atual ainda pendentes. |
| paranormal_sangue_sangue_fervente | Sangue Fervente | Parcialmente automatizado | A escolha de FOR ou AGI é registrada. Pendente: Bônus enquanto machucado e sua ampliação por Afinidade. |
| paranormal_sangue_sangue_vivo | Sangue Vivo | Pendente | Efeito próprio ainda não integrado ao motor. |

## Origens — 26

Todas preservam as duas perícias de origem. Uma origem com poder manual permanece parcialmente automatizada.

| ID oficial | Origem | Estado | Cobertura do poder |
|---|---|---|---|
| academico | Acadêmico | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| agente_de_saude | Agente de Saúde | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| amnesico | Amnésico | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| artista | Artista | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| atleta | Atleta | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| chef | Chef | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| criminoso | Criminoso | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| cultista_arrependido | Cultista Arrependido | Parcialmente automatizado | Automático: SAN inicial pela metade |
| desgarrado | Desgarrado | Parcialmente automatizado | Automático: +PV máximo por NEX |
| engenheiro | Engenheiro | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| executivo | Executivo | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| investigador | Investigador | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| lutador | Lutador | Totalmente automatizado | Automático: +2 dano corpo a corpo |
| magnata | Magnata | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| mercenario | Mercenário | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| militar | Militar | Parcialmente automatizado | +2 no dano de armas de fogo oficiais reconhecidas; outros ataques de fogo e casos antigos ainda pendentes. |
| operario | Operário | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| policial | Policial | Totalmente automatizado | Automático: +2 Defesa |
| religioso | Religioso | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| servidor_publico | Servidor Público | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| teorico_da_conspiracao | Teórico da Conspiração | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| ti | T.I. | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| trabalhador_rural | Trabalhador Rural | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| trambiqueiro | Trambiqueiro | Parcialmente automatizado | Manual ou condicional; sem aplicação permanente validada. |
| universitario | Universitário | Parcialmente automatizado | Automático: +PE máximo em NEX ímpar |
| vitima | Vítima | Parcialmente automatizado | Automático: +SAN máximo por NEX |

## Itens e equipamentos — 116

São 106 itens inventariáveis, oito modificações, uma Coronhada e um medidor pendente. Categoria e carga genéricas não contam como execução do efeito próprio.

| ID oficial | Item | Categoria/tipo | Estado | Cobertura ou pendência |
|---|---|---|---|---|
| faca | Faca | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| martelo | Martelo | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| punhal | Punhal | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| bastao | Bastão | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| machete | Machete | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| lanca | Lança | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| cajado | Cajado | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| arco | Arco | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| besta | Besta | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| pistola | Pistola | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| revolver | Revólver | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| fuzil_de_caca | Fuzil de caça | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| machadinha | Machadinha | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| nunchaku | Nunchaku | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| corrente | Corrente | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| espada | Espada | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| florete | Florete | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| machado | Machado | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| maca | Maça | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| acha | Acha | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| gadanho | Gadanho | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| katana | Katana | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| marreta | Marreta | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| montante | Montante | Armas | Totalmente automatizado | Ataque, dano e crítico básicos; categoria e carga. |
| motosserra | Motosserra | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| arco_composto | Arco composto | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| balestra | Balestra | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| submetralhadora | Submetralhadora | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| espingarda | Espingarda | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| fuzil_de_assalto | Fuzil de assalto | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| fuzil_de_precisao | Fuzil de precisão | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| bazuca | Bazuca | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| lanca_chamas | Lança-chamas | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| metralhadora | Metralhadora | Armas | Parcialmente automatizado | Dados básicos integrados; propriedade especial, munição ou recarga ainda pendente. |
| balas_curtas | Balas curtas | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| balas_longas | Balas longas | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| cartuchos | Cartuchos | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| combustivel | Combustível | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| flechas | Flechas | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| foguete | Foguete | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| caixa_de_dardos | Caixa de dardos | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| caixa_de_cargas_sinalizadoras | Caixa de cargas sinalizadoras | Munições | Pendente | Inventário e carga; vínculo, consumo e duração pendentes. |
| protecao_leve | Proteção leve | Proteções | Totalmente automatizado | Defesa +5 quando equipada e Defesa automática. |
| protecao_pesada | Proteção pesada | Proteções | Parcialmente automatizado | Defesa +10; penalidade de carga e proficiência pendentes. |
| escudo | Escudo | Proteções | Parcialmente automatizado | Defesa +2 quando equipado e empunhado; proficiência não é validada. |
| kit_de_pericia | Kit de perícia | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| utensilio | Utensílio | Geral | Totalmente automatizado | Bônus +2 na perícia escolhida quando equipado e empunhado. |
| vestimenta | Vestimenta | Geral | Totalmente automatizado | Bônus +2 na perícia escolhida; limite de duas peças e sem repetir perícia. |
| granada_atordoamento | Granada de atordoamento | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| granada_fragmentacao | Granada de fragmentação | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| granada_fumaca | Granada de fumaça | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| granada_incendiaria | Granada incendiária | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| mina_antipessoal | Mina antipessoal | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| algemas | Algemas | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| arpeu | Arpéu | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| bandoleira | Bandoleira | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| binoculos | Binóculos | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| bloqueador_de_sinal | Bloqueador de sinal | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| cicatrizante | Cicatrizante | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| corda | Corda | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| equipamento_de_sobrevivencia | Equipamento de sobrevivência | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| lanterna_tatica | Lanterna tática | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| mascara_de_gas | Máscara de gás | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| mochila_militar | Mochila militar | Geral | Totalmente automatizado | Capacidade +2 somente equipada; ocupa zero espaço. |
| oculos_visao_termica | Óculos de visão térmica | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| pe_de_cabra | Pé de cabra | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| pistola_de_dardos | Pistola de dardos | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| pistola_sinalizadora | Pistola sinalizadora | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| soqueira | Soqueira | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| spray_de_pimenta | Spray de pimenta | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| taser | Taser | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| traje_hazmat | Traje hazmat | Geral | Parcialmente automatizado | RD químico 10 equipada; +5 ambiental contextual pendente. |
| amarras_de_elemento | Amarras (de elemento) | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| camera_de_aura_paranormal | Câmera de aura paranormal | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| componentes_ritualisticos_de_elemento | Componentes ritualísticos (de elemento) | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| emissor_de_pulsos_paranormais | Emissor de pulsos paranormais | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| escuta_de_ruidos_paranormais | Escuta de ruídos paranormais | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| scanner_de_manifestacao_paranormal | Scanner de manifestação paranormal (de elemento) | Geral | Pendente | Inventário e carga; efeito próprio ainda manual. |
| coracao_pulsante | Coração Pulsante | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| coroa_de_espinhos | Coroa de Espinhos | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| frasco_de_vitalidade | Frasco de Vitalidade | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| perola_de_sangue | Pérola de Sangue | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| punhos_enraivecidos | Punhos Enraivecidos | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| seringa_de_transfiguracao | Seringa de Transfiguração | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| amarras_mortais | Amarras Mortais | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| casaco_de_lodo | Casaco de Lodo | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| coletora | Coletora | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| cranio_espiral | Crânio Espiral | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| frasco_de_lodo | Frasco de Lodo | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| vislumbre_do_fim | Vislumbre do Fim | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| aneis_do_elo_mental | Anéis do Elo Mental | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| lanterna_reveladora | Lanterna Reveladora | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| mascara_das_pessoas_nas_sombras | Máscara das Pessoas nas Sombras | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| municao_jurada | Munição Jurada | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| pergaminho_da_pertinacia | Pergaminho da Pertinácia | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| arcabuz_dos_moretti | Arcabuz dos Moretti | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| bateria_reversa | Bateria Reversa | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| peitoral_da_segunda_chance | Peitoral da Segunda Chance | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| relogio_de_arnaldo | Relógio de Arnaldo | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| talisma_da_sorte | Talismã da Sorte | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| teclado_de_conexao_neural | Teclado de Conexão Neural | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| tela_do_pesadelo | Tela do Pesadelo | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| veiculo_energizado | Veículo Energizado | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| jaqueta_de_verissimo | Jaqueta de Veríssimo | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| dedo_decepado | Dedo Decepado | Itens Amaldiçoados | Pendente | Inventário e carga; efeito próprio ainda manual. |
| selos_paranormais | Selos Paranormais | Itens Amaldiçoados | Parcialmente automatizado | Categoria por círculo; conjuração e consumo pendentes. |
| antibombas | Antibombas | Proteções / modification | Parcialmente automatizado | Categoria e espaços; bônus especial ainda pendente. |
| blindada | Blindada | Proteções / modification | Parcialmente automatizado | RD geral +5 exibida em Resistências; mitigação automática do dano ainda pendente. |
| discreta | Discreta | Proteções / modification | Parcialmente automatizado | Categoria e espaços; bônus especial ainda pendente. |
| reforcada | Reforçada | Proteções / modification | Totalmente automatizado | Defesa +2, categoria e espaço quando anexada à proteção equipada. |
| aprimorado | Aprimorado | Geral / modification | Parcialmente automatizado | Categoria e bônus principal +5; função adicional e repetição ainda pendentes. |
| discreto_acessorio | Discreto | Geral / modification | Parcialmente automatizado | Categoria e espaços; bônus especial ainda pendente. |
| funcao_adicional | Função adicional | Geral / modification | Parcialmente automatizado | Categoria e espaços; bônus especial ainda pendente. |
| instrumental | Instrumental | Geral / modification | Parcialmente automatizado | Categoria e espaços; bônus especial ainda pendente. |
| coronhada | Coronhada | Armas / alternative_attack | Pendente | Ataque alternativo cadastrado, mas não oferecido automaticamente pela arma. |
| medidor_de_estabilidade_da_membrana | Medidor de Estabilidade da Membrana | Geral / pending | Pendente | Registro sem estatísticas confirmadas; não inventariável. |

## Limites desta etapa

- Permanecem manuais habilidades ativas, custos de PE, efeitos narrativos, munição e recarga, penalidade da proteção pesada, proficiências, mitigação automática de RD e benefícios de Afinidade.
- A proteção pesada concede Defesa, mas sua penalidade de carga ainda não entra nas perícias. O escudo concede Defesa se empunhado, mas a proficiência não é verificada.
- O aumento passivo de máximo de PV/PE não concede automaticamente o mesmo ganho ao valor atual ao ser adquirido; a evolução já existente deve ser conciliada antes de considerar esses poderes completos.
- A lista reflete leitura de código e testes locais; publicação exige atualização das Edge Functions `dice-roll` e `game-action` para compartilhar os novos cálculos.


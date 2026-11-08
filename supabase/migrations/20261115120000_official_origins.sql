-- Catálogo de leitura: não altera fichas nem origens personalizadas existentes.
begin;

create table public.official_origins (
 id text primary key check (id ~ '^[a-z][a-z0-9_]{1,79}$'),
 name text not null unique check (length(trim(name)) between 2 and 120),
 description text not null check (length(trim(description)) > 0),
 trained_skills text[] not null,
 power_name text not null check (length(trim(power_name)) > 0),
 power_description text not null check (length(trim(power_description)) > 0),
 mechanics jsonb not null default '{}'::jsonb check (jsonb_typeof(mechanics) = 'object'),
 check ((id = 'amnesico' and cardinality(trained_skills) = 0) or
        (id <> 'amnesico' and cardinality(trained_skills) = 2))
);

alter table public.official_origins enable row level security;
create policy official_origins_read on public.official_origins for select to authenticated
 using (private.account_ready());
revoke all on public.official_origins from public, anon, authenticated;
grant select on public.official_origins to authenticated;
grant select on public.official_origins to service_role;

-- Resumos das páginas fornecidas pelo proprietário. 'manual' significa que o
-- catálogo documenta a regra, mas a ficha não executa o poder automaticamente.
insert into public.official_origins (id,name,description,trained_skills,power_name,power_description,mechanics) values
('academico','Acadêmico','Pesquisador ou professor cujo trabalho se aproximou de mistérios paranormais.',array['Ciências','Investigação'],'Saber é Poder','Ao fazer um teste com Intelecto, pode gastar 2 PE para receber +5.', '{"automation":"manual","cost_pe":2,"bonus":5,"condition":"teste com Intelecto"}'),
('agente_de_saude','Agente de Saúde','Profissional da saúde habituado a atender e cuidar de pessoas.','{Intuição,Medicina}','Técnica Medicinal','Ao curar um personagem, soma seu Intelecto aos PV recuperados.', '{"automation":"manual","condition":"cura de personagem","bonus_attribute":"intellect"}'),
('amnesico','Amnésico','Pessoa que perdeu grande parte da memória e procura entender o próprio passado.',array[]::text[],'Vislumbres do Passado','Uma vez por sessão, pode fazer teste de Intelecto DT 10 para recordar pessoa ou lugar anterior à amnésia. Se passar, recebe 1d4 PE temporários e informação útil definida pelo mestre.', '{"automation":"manual","skill_choice_count":2,"skill_choice_authority":"mestre","frequency":"uma vez por sessão","test":"Intelecto DT 10"}'),
('artista','Artista','Artista cuja obra pode ter sido marcada por uma experiência paranormal.','{Artes,Enganação}','Magnum Opus','Uma vez por missão, pode estabelecer que alguém na cena reconhece sua obra; recebe +5 em testes de Presença e perícias baseadas nela contra essa pessoa. O mestre pode estender o bônus.', '{"automation":"manual","frequency":"uma vez por missão","bonus":5,"condition":"pessoa reconhece a obra"}'),
('atleta','Atleta','Praticante de esporte individual ou coletivo.','{Acrobacia,Atletismo}','110%','Ao testar perícia de Força ou Agilidade, exceto Luta e Pontaria, pode gastar 2 PE para receber +5.', '{"automation":"manual","cost_pe":2,"bonus":5,"exceptions":["Luta","Pontaria"]}'),
('chef','Chef','Pessoa que cozinha por profissão ou paixão.',array['Fortitude','Profissão (cozinheiro)'],'Ingrediente Secreto','Em interlúdio, ao cozinhar um prato especial com a ação alimentar-se, você e o grupo recebem benefício de dois pratos; benefícios iguais não acumulam.', '{"automation":"manual","profession_specialty":"cozinheiro","condition":"interlúdio"}'),
('criminoso','Criminoso','Pessoa com passado fora da lei, agora envolvida com a Ordem.','{Crime,Furtividade}','O Crime Compensa','Ao fim de uma missão, escolha um item encontrado; na próxima missão, ele entra no inventário sem contar para o limite de itens por patente.', '{"automation":"manual","condition":"item encontrado na missão"}'),
('cultista_arrependido','Cultista Arrependido','Ex-integrante de culto paranormal que passou a lutar pela Ordem.','{Ocultismo,Religião}','Traços do Outro Lado','Recebe um poder paranormal à escolha; começa com metade da Sanidade normal da classe.', '{"automation":"initial_sanity","choice":"poder paranormal","initial_sanity_multiplier":0.5}'),
('desgarrado','Desgarrado','Pessoa que aprendeu a sobreviver longe de uma vida convencional.','{Fortitude,Sobrevivência}','Calejado','Recebe +1 PV para cada 5% de NEX.', '{"automation":"resource_growth","resource":"pv","per_nex":5,"amount":1}'),
('engenheiro','Engenheiro','Profissional que cria ou conserta dispositivos e equipamentos.','{Profissão,Tecnologia}','Ferramenta Favorita','Um item escolhido, exceto arma, conta como uma categoria abaixo; categoria II conta como I, por exemplo.', '{"automation":"manual","choice":"item não arma"}'),
('executivo','Executivo','Profissional acostumado a processos, documentos e decisões corporativas.','{Diplomacia,Profissão}','Processo Otimizado','Ao fazer um teste de perícia durante um teste estendido, ou ao usar uma ação para revisar documentos físicos ou digitais, pode gastar 2 PE para receber +5 no teste.', '{"automation":"manual","cost_pe":2,"bonus":5,"conditions_any":["teste de perícia durante teste estendido","usar ação para revisar documentos físicos ou digitais"]}'),
('investigador','Investigador','Profissional dedicado a encontrar pistas e resolver mistérios.','{Investigação,Percepção}','Faro para Pistas','Uma vez por cena, em teste para procurar pistas, pode gastar 1 PE para receber +5.', '{"automation":"manual","cost_pe":1,"bonus":5,"frequency":"uma vez por cena"}'),
('lutador','Lutador','Praticante de luta ou esporte de combate.','{Luta,Reflexos}','Mão Pesada','Recebe +2 em rolagens de dano com ataques corpo a corpo.', '{"automation":"melee_damage","amount":2}'),
('magnata','Magnata','Pessoa com grande patrimônio ou acesso a riqueza.','{Diplomacia,Pilotagem}','Patrocinador da Ordem','Seu limite de crédito é sempre considerado um nível acima do atual.', '{"automation":"manual","credit_level_bonus":1}'),
('mercenario','Mercenário','Soldado de aluguel habituado a serviços perigosos.','{Iniciativa,Intimidação}','Posição de Combate','No primeiro turno de cada cena de ação, pode gastar 2 PE para receber uma ação de movimento adicional.', '{"automation":"manual","cost_pe":2,"condition":"primeiro turno de cena de ação"}'),
('militar','Militar','Integrante de força militar treinado com armas de fogo.','{Pontaria,Tática}','Para Bellum','Recebe +2 em rolagens de dano com armas de fogo.', '{"automation":"manual","bonus":2,"condition":"arma de fogo"}'),
('operario','Operário','Trabalhador de ofício manual acostumado a ferramentas.','{Fortitude,Profissão}','Ferramenta de Trabalho','Escolha uma arma simples ou ferramenta utilizável como arma, a critério do mestre; recebe +1 em ataque, dano e margem de ameaça com ela.', '{"automation":"manual","choice":"arma simples ou ferramenta","bonus":1}'),
('policial','Policial','Integrante de força de segurança pública.','{Percepção,Pontaria}','Patrulha','Recebe +2 em Defesa.', '{"automation":"defense","amount":2}'),
('religioso','Religioso','Pessoa dedicada à fé e a acolher quem enfrenta dificuldades.','{Religião,Vontade}','Acalentar','Recebe +5 em testes de Religião para acalmar; ao acalmar uma pessoa, ela recupera 1d6 + sua Presença em Sanidade.', '{"automation":"manual","condition":"acalmar pessoa","bonus":5}'),
('servidor_publico','Servidor Público','Profissional que conhece o funcionamento de serviços e instituições públicas.','{Intuição,Vontade}','Espírito Cívico','Ao fazer um teste para ajudar, pode gastar 1 PE para aumentar em +2 o bônus concedido.', '{"automation":"manual","cost_pe":1,"bonus":2,"condition":"teste de ajuda"}'),
('teorico_da_conspiracao','Teórico da Conspiração','Pesquisador de conspirações que desconfiava da explicação oficial dos fatos.','{Investigação,Ocultismo}','Eu Já Sabia','Recebe resistência a dano mental igual ao seu Intelecto.', '{"automation":"manual","resistance":"mental","bonus_attribute":"intellect"}'),
('ti','T.I.','Especialista em sistemas informatizados.','{Investigação,Tecnologia}','Motor de Busca','A critério do mestre, com acesso à internet, pode gastar 2 PE para substituir um teste de qualquer perícia por Tecnologia.', '{"automation":"manual","cost_pe":2,"condition":"internet e aprovação do mestre"}'),
('trabalhador_rural','Trabalhador Rural','Pessoa habituada ao campo, à natureza e a terrenos difíceis.','{Adestramento,Sobrevivência}','Desbravador','Em teste de Adestramento ou Sobrevivência, pode gastar 2 PE para receber +5. Não sofre penalidade de deslocamento por terreno difícil.', '{"automation":"manual","cost_pe":2,"bonus":5,"condition":"Adestramento ou Sobrevivência"}'),
('trambiqueiro','Trambiqueiro','Pessoa que usa lábia, pequenos golpes e falsificação para viver.','{Crime,Enganação}','Impostor','Uma vez por cena, pode gastar 2 PE para substituir teste de qualquer perícia por Enganação.', '{"automation":"manual","cost_pe":2,"frequency":"uma vez por cena"}'),
('universitario','Universitário','Estudante universitário envolvido em mistérios paranormais.','{Atualidades,Investigação}','Dedicação','Recebe +1 PE e mais +1 PE em cada NEX ímpar posterior (15%, 25%...). O limite de PE por turno progride um ponto a cada 5% de NEX, sem efeitos sobre esse limite.', '{"automation":"resource_growth","resource":"pe","initial":1,"every_other_nex_step":1,"pe_per_turn_limit":"manual"}'),
('vitima','Vítima','Sobrevivente de experiência paranormal traumática.','{Reflexos,Vontade}','Cicatrizes Psicológicas','Recebe +1 de Sanidade para cada 5% de NEX.', '{"automation":"resource_growth","resource":"sanidade","per_nex":5,"amount":1}')
on conflict (id) do nothing;

commit;

# Etapa 11 — tabletop (implementação local)

## Arquitetura

`/campanhas/:id/tabletop` usa a mesma campanha, fichas de campanha, inventário, rolagens, ações de recursos e encontros da Central do Mestre. A migração `20261111120000_tabletop.sql` acrescenta cenas, acessos selecionados, tokens, passagens, marcadores, eventos e pedidos de ataque. A ficha pessoal não é alterada por estas estruturas.

As posições são normalizadas de 0 a 1. Movimentos e passagens passam por RPCs com autorização, bloqueio de linha, revisão e comandos idempotentes. O mestre configura cenas e tokens; o jogador movimenta apenas seu token visível. O servidor verifica a campanha em cada vínculo. Um evento registra cada movimento concluído, transição e revelação/ocultação de passagem ou marcador. Uma cena só pode ser excluída pela RPC se estiver sem mapa, tokens, acessos, passagens, marcadores e histórico.

Mapas e imagens de token usam o bucket privado `mesa-images`. Os metadados `media_assets` continuam privados; a leitura é estendida somente a usuários autorizados da cena. URLs assinadas expiram e são renovadas na página. A interface também consulta o servidor a cada dez segundos quando Realtime não entrega eventos.

## Combate

O jogador ou mestre escolhe atacante, ataque, perícia e alvo. `tabletop-combat` solicita a rolagem ao motor `dice-roll` e grava um pedido que vincula a rolagem oficial aos dois tokens. O mestre verifica o acerto e confirma ou rejeita. Em caso de acerto, uma segunda rolagem oficial produz o dano. O backend lê a **ficha de campanha do defensor** e seu inventário, calcula a resistência configurada para o tipo de dano e chama `record_resource_action` da Etapa 10. A RPC compara as revisões do atacante e defensor, impede repetição de dano e registra as referências da resolução. Pedidos pendentes são cancelados quando um token envolvido é removido.

O sistema interrompe a aplicação automática quando faltam tipo de dano válido, PV máximo, resistência inteira não negativa, regra para proteções ou regra de crítico. Acertos exigem confirmação do mestre: a documentação existente não certifica uma regra universal de acerto. Ataques de múltiplos tipos, imunidade/vulnerabilidade não representada pelo contrato, poderes e rituais continuam com resolução manual autorizada na ficha/Central. Não há simulação de efeitos ou recursos nesses casos.

## Estado e limites atuais

- Retratos de tokens e estados visuais narrativos (`normal`, `wounded`, `down`, `marked`) são configurados pelo mestre. Esses estados **não** representam um segundo valor de PV; condições e recursos exibidos vêm da ficha autorizada. Não há troca automática de imagem por condição.
- Encontros e ordem de iniciativa são lidos da Etapa 09. O mestre pode avançar o turno com a RPC existente; o movimento livre continua independente do turno.
- Notificações globais usam apenas ações confirmadas em `game_actions`, deduplicadas pelo ID. O texto mostra variação e valor atual, sem revelar o motivo secreto. Alterações de máximo e recursos personalizados ainda não geram esse evento.
- Marcadores mostram texto e visibilidade, sem inventário ou coleta automática. Cenas duplicadas copiam preparação/mapa, sem copiar tokens. O upload de mapa exige PNG/JPEG/WebP, até 5 MiB e 16 megapixels; imagens acima do limite são recusadas, sem compressão silenciosa.
- O uso de Realtime, Storage, Edge Functions e a experiência visual com duas sessões dependem de validação no Supabase real. Testes em PGlite não provam o comportamento da instalação remota.

## Ordem de ativação, quando autorizada pelo proprietário

1. Conferir **somente por leitura** no projeto correto as tabelas e RPCs das etapas 001–10, a revisão de `content_instances`, as permissões do `service_role`, o bucket privado e as políticas de Storage. O histórico remoto incompleto não autoriza reaplicar migrações antigas.
2. Revisar/aplicar **uma vez** `supabase/migrations/20261111120000_tabletop.sql` no SQL Editor. Não usar `db push` ou `db reset` em produção para esta etapa.
3. Fazer deploy das Edge Functions `dice-roll` (limite seguro de inventário atualizado) e **nova** `tabletop-combat`, com `ALLOWED_ORIGINS` e segredo de backend já adotados pelo projeto. `game-action` não foi alterada nesta etapa.
4. Publicar o frontend após banco e funções. Testar mestre e jogador reais: cena privada/selecionada, imagem assinada, token próprio/alheio, passagem oculta/visível, rolagem, confirmação, resistência, idempotência, reconexão e layout móvel.

Nenhuma das operações remotas acima foi executada durante a implementação local.

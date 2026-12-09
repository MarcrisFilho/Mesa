# Identidade visual do MESA — projeto

Data: 2026-12-09 · Pedido por: Marcris · Base: `MESA_Manual_Identidade_Visual_V2.pdf` (manual do Marcris) + brainstorm na thread do projeto.

## Intenção

Hoje o MESA funciona, mas parece "front-end cru": telas travadas, informação bagunçada, nada se mexe, sem identidade. Ao abrir o site, a pessoa deve sentir que está **abrindo um jogo de investigação sobrenatural**, e isso já prepara o clima da sessão.

Clima escolhido: **sobrenatural cinematográfico**. O site é calmo, elegante e legível na maior parte do tempo (a ficha é usada por horas), e o paranormal aparece nos momentos que importam: rolagem, crítico, dano, perda de sanidade, ritual.

## Objetivos

- Aplicar a identidade do manual (arquivo investigativo: pastas kraft, papel, carimbos, tarjas, vermelho evidência) no site inteiro, com marca **própria**, sem depender da arte de Ordem Paranormal (sai o mural da Ordem).
- Dar **vida**: uma linguagem de movimento ligada às metáforas do dossiê.
- Organizar a informação com hierarquia clara e peças compartilhadas.
- Ficha com **tema estético do elemento** do personagem a partir de NEX 50% com afinidade escolhida.

## Não objetivos (não muda)

- Regras, sistemas, fórmulas, fluxo do jogo, dados, rotas, permissões, RLS, Supabase, Edge Functions, migrações.
- Nenhuma funcionalidade é removida: personagens, fichas, tokens, mapas, tabletop, encontros, criações, criaturas, NPCs, convites, exclusão de campanha.
- Pacotes de regras (Ordem, D&D…) são futuros: só deixamos a identidade preparada para um "toque" por pacote.

## Anti-objetivos (seria fracasso)

- Site bonito mas lento, ou que aumente requisições/egress (texturas pesadas, fontes de CDN em cascata).
- Animações que piscam sozinhas ou atrapalham durante a sessão.
- Texto ilegível (Special Elite em tamanho pequeno, vermelho pequeno sobre preto).
- "Colcha de retalhos": cada tela com botões e cores próprios.

## Identidade (do manual, com ajustes aprovados)

- **Logo**: arte original do Marcris (papel rasgado, pastas, fitas e barras vermelhas), usada em login, capa e abertura. Para tamanhos pequenos (topo no celular, favicon) usa-se o **símbolo** da pasta com as três barras, em SVG.
- **Paleta institucional**: Abismo `#0B0B0B` (fundo, ~50%), Carvão `#1A1A1A` (painéis, ~25%), Kraft `#B6A78B` (pastas e detalhes, ~12%), Papel `#E5DFD0` (texto e documentos, ~8%), Evidência `#8F2929` (marca e alertas, ~5%). Ajuste aprovado: um vermelho mais claro derivado (`#D2564F`) só para texto pequeno/ícones vermelhos sobre fundo escuro (contraste AA).
- **Cores temáticas** (elementos): Sangue `#981F32`, Morte `#555555`, Conhecimento `#C8A34F`, Energia `#873DD1`, Medo `#DADDE5`. Nunca substituem a paleta institucional; aparecem em rituais, no tema da ficha e nas "manifestações".
- **Tipografia**: Special Elite só em títulos documentais, carimbos e capas (≥ 20 px); IBM Plex Mono em códigos, valores, metadados e etiquetas; IBM Plex Sans na interface e em textos longos. Fontes servidas localmente (WOFF2, subconjunto latino) para não depender de CDN.
- **Ícones**: Lucide (já instalado), traço 1,75–2 px, mapeamento do manual.
- **Acabamento**: carimbos, fitas, clipes e tarjas em CSS/SVG (ajuste aprovado: nada de imagens pesadas). Desgaste só nas bordas. Uma única textura leve e repetível de papel/ruído.
- Espaçamento 4/8/12/16/24/32; raios 2–6 px; bordas 1 px Kraft com opacidade.

## Linguagem de movimento (acréscimo ao manual)

Movimento responde a ações, nunca fica em loop chamando atenção.

- **Abrir** (entrar numa campanha/ficha, abrir modal): a pasta/folha desliza e "assenta" (≈ 250–350 ms, leve overshoot).
- **Trocar de aba**: a divisória desliza para a aba nova.
- **Salvar**: um pequeno carimbo "ARQUIVADO" bate e some.
- **Revelar**: tarja de censura se apaga revelando o conteúdo (entrada de tela, informação descoberta).
- **Manifestação paranormal**: em crítico, dano, perda de sanidade e ritual, a cor do elemento (ou Evidência) invade o documento por um instante (brilho/mancha/tremor curto).
- **Entrada do site**: a logo "acontece" (as pastas sobem, o papel assenta, as fitas colam) uma vez por visita ao login.
- Tudo respeita `prefers-reduced-motion` (vira troca instantânea) e usa só `transform`/`opacity`/`filter` para não pesar.

## Tema da ficha por elemento

Já existe `sheetAffinityTheme()` (`src/components/character/sheet-theme.js`), que devolve o elemento quando NEX ≥ 50% e há afinidade. O trabalho é só visual: cada elemento define um conjunto de variáveis (cor de destaque, tom do papel/fundo, cor das barras de recurso, motivo decorativo sutil e a cor da manifestação). Sem afinidade, a ficha usa a paleta institucional.

## Abordagem escolhida

Consideradas: (1) tudo de uma vez — coerente mas enorme e difícil de testar; (2) tela por tela direto — rápido mas vira colcha de retalhos; (3) **base primeiro, depois tela por tela** — escolhida pelo Marcris. A base troca a cara do site todo de uma vez; depois cada área é refinada com as mesmas peças, conferindo que nada sumiu.

Ordem: 1) base (tokens, fontes, ícones, movimento, peças comuns) → 2) entrada e menu → 3) campanhas → 4) ficha com tema do elemento → 5) criações e criaturas → 6) tabletop, mapas e tokens.

## Restrições

- Somente CSS/JSX de apresentação; sem dependências novas pesadas (nenhuma lib de animação: CSS + Web Animations API).
- Não aumentar requisições de rede além das fontes locais e da logo; seguir `MESA LOW EGRESS`.
- Assets de `public/assets/(backgrounds|sheet|branding)` com nome novo ou `?v=` novo (cache de 7 dias).
- `npm test`, `npm run build`, `npm run lint` passando a cada etapa.
- Deploy: o Marcris pediu deploy ao final com link para testar. Antes de promover para produção, mandar um link de teste (Preview).

## Decisões deixadas a quem implementa

Texturas exatas, curvas e durações finas de animação, layout fino de cada tela dentro das peças acima, e como cada elemento se manifesta visualmente, desde que dentro das regras acima.

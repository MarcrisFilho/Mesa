# Redesign do MESA: estado

Publicado em 2026-12-20, a pedido do Marcris: commit `279b097`, deploy `mesa-feje4jql9`. O deploy anterior é `mesa-qlrewepfj`.

**Etapa:** no ar, com revisão visual do Marcris pendente.
**Próximo passo:** conferir no site real com login e em celular físico.

Relatório completo: [docs/redesign/RELATORIO.md](docs/redesign/RELATORIO.md).

## Decisões

- Entrada em duas colunas (texto à esquerda, pasta à direita). A versão centrada foi descartada: no celular empurra o botão de entrar para fora da primeira tela e no computador reduz a pasta.
- Vidro fumê em CSS próprio. Liquid Glass recusado: texto claro ilegível sobre o kraft e 33 kB a mais.
- ProfitizeBuild não estava disponível por MCP. Foram usadas as composições do PDF.
- Botão da demonstração ativo com "Sem cadastro", pela instrução mais recente do Marcris.
- Pasta 3D só na entrada e na coleção, uma por vez, baixada no primeiro gesto ou ponteiro sobre a lista.
- Textura apenas em objetos. Títulos em Lora, sem papel rasgado.

## Arquivos

Alterados: ver `git status`. `src/App.jsx`, `src/demo/`, `docs/demo/`, `scripts/demo-lab/` e `tests/demo-case.test.mjs` são da tarefa da demonstração.

Novos: `src/pages/LandingPage.jsx`, `src/components/{ConnectionNotice,DemoLink}.jsx`, `src/components/{folder3d,glass,library}/`, `src/brand/screens/{landing,login}.css`, `public/assets/pasta/`, fontes Lora, `design/kit-v3/`, `scripts/redesign-lab/`, `tests/redesign-folder.test.mjs`, `docs/redesign/`.

Removido: `src/brand/screens/auth-hero.css`.

## Testes

607 de 611 passaram. As 4 falhas restantes já existiam antes do redesign (antes eram 6): `private-image-persistence` trava sem terminar e foi encerrado à mão, e o teste do Tabletop em Chromium falha em 1366 × 768, 1920 × 1080 e no grupo que reúne os dois. Lint com 0 erros, build passou e o roteiro de navegador passou nos 15 itens.

## Pendências

Ver a seção "O que não foi verificado" do relatório.

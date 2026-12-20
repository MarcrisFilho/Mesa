# Redesign do MESA: relatório

2026-12-20. Tudo está só neste computador, sem commit, envio ou publicação.

Imagens: [antes e depois em 1440 px](antes-depois-1440.webp), [antes e depois em 360 px](antes-depois-360.webp), [duas composições da entrada](composicoes-entrada.webp), [vidro próprio e Liquid Glass](vidro-css-x-liquid-glass.webp).

## O que mudou

| Área | Mudança |
| --- | --- |
| `/` | Página inicial nova: frase, Entrar no MESA, Visualização demo, pasta 3D e três cenas do produto com dados inventados |
| `/auth`, `/trocar-senha`, `/convite` | Login curto que cabe na primeira tela do celular. Link direto continua voltando ao destino. Convite inválido mostra mensagem clara |
| `/app` | Personagens em lista com busca, classe, ordem e prévia da pasta. Campanhas sem cartões repetidos. Filtros e rolagem voltam como estavam |
| Ficha | Superfícies lisas, títulos legíveis, barras em 200 ms, perícia rolada acende, botões de 44 px no celular, evolução de NEX no mesmo padrão |
| Campanha | Abas com fita vermelha, linhas no lugar de caixas, aba ativa sempre visível no celular. Todas as 8 abas, NPCs, criaturas, combates e importador |
| Homebrew | Lista em linhas, filtros em duas colunas no celular |
| Tabletop e mural | Só aparência. Botão do mural preservado para mestre e jogador |
| Geral | Cores, tipografia, espaços, foco e tempos em `src/brand/tokens.css`. Aviso de sem conexão e de conexão de volta |

## Dependências

- `three` 0.187 (MIT): só na pasta, 163,6 kB gzip, baixado sob demanda.
- `motion` 15 (MIT): só na coleção, 48,8 kB gzip, baixado sob demanda.
- Fonte Lora (SIL OFL, licença em `public/assets/fonts/LORA-OFL.txt`).
- Todas gratuitas.

**Liquid Glass:** testado e recusado. O texto claro some sobre o kraft e custa 33 kB gzip. O vidro fumê é CSS próprio (`src/components/glass`).
**ProfitizeBuild:** não estava disponível por MCP. Usei as composições do PDF.

## Medições

Bancada local com banco em memória e dados inventados (`scripts/redesign-lab`).

| Item | Resultado |
| --- | --- |
| Lint | 0 erros, 51 avisos, o mesmo número de antes |
| Build | passou |
| Testes | 607 de 611 passaram. As 4 falhas restantes já existiam antes do redesign (antes eram 6): `private-image-persistence` trava sem terminar e foi encerrado à mão, e o teste do Tabletop em Chromium falha em 1366 × 768, 1920 × 1080 e no grupo que reúne os dois |
| Telas em 1440, 768 e 360 px | 45 capturas, sem rolagem lateral. Também em zoom de 200% (7 telas) |
| Contraste e acessibilidade (axe, WCAG A/AA) | 9 telas sem violação |
| Pasta 3D | 1 canvas após 13 trocas rápidas, 0 desenhos parada |
| 20 fichas abertas e fechadas | memória de 9,0 MB (após 5) para 10,9 MB (após 20); mesmo número de elementos |
| Sem WebGL e movimento reduzido | imagem do kit no lugar do 3D, todas as ações funcionam |
| Rede de 1,6 Mb/s com 300 ms | botão de entrar em cerca de 5 s e LCP de 6,8 s. A bancada serve sem compressão, então é pior que o site real |
| Outros fluxos | login, senha errada, salvamento automático do nome, importação, troca de cena ao vivo, segredos ocultos do jogador, teclado, aviso de conexão |

JavaScript das telas (gzip, antes e depois): entrada 2,4 e 3,1 kB; painel 5,8 e 14,3 kB; ficha 67,6 e 66,8 kB; campanha 53,6 e 53,8 kB.

## Impacto de recursos

Nenhuma consulta, canal Realtime, função ou imagem privada nova. Na mesma bancada, versão antiga e nova fizeram o mesmo número de requisições ao servidor e receberam os mesmos bytes em personagens, ficha, campanhas, campanha, homebrew e tabletop. Escolher personagem na lista faz 0 requisições.

Arquivos estáticos novos na Vercel: modelo 3D de 497 kB, imagens da pasta de até 75 kB e três cenas (80, 56 e 35 kB), com cache de 7 dias.

## O que não foi verificado

- Site real, contas reais e aparelhos físicos. Tudo foi feito em navegador de computador com tamanho e toque simulados.
- PV, PE, SAN, rolagem de dados e exclusão de campanha passam por Edge Functions ausentes na bancada. A aparência foi vista; o resultado do servidor, não. O código dessas chamadas não mudou.
- Confirmar uma evolução de NEX: a janela foi aberta, não concluída.
- Leitor de tela.
- Sem 3D, a etiqueta da pasta fica em branco. O nome aparece ao lado.

## Como revisar

Na pasta do projeto:

```powershell
npm run dev
```

Abra `/` sem login, depois entre e confira `/app?modo=jogador`, uma ficha, uma campanha e o tabletop. Esse comando usa o `.env.local`, portanto as alterações que você fizer são gravadas no banco configurado ali.

Para repetir a validação com dados inventados:

```powershell
node scripts/redesign-lab/check.mjs
```

## Como desfazer

Os comandos abaixo apagam o redesign deste computador e mantêm `src/App.jsx` e a demonstração. A demonstração continua em `/demo`, mas perde o botão na entrada e foi vista apenas com o visual novo. Guarde uma cópia antes:

```powershell
git diff --binary --output=redesign.patch
```

```powershell
git restore -- . ":(exclude)src/App.jsx"
```

```powershell
Remove-Item -Recurse src/pages/LandingPage.jsx, src/components/ConnectionNotice.jsx, src/components/DemoLink.jsx, src/components/folder3d, src/components/glass, src/components/library, src/brand/screens/landing.css, src/brand/screens/login.css, public/assets/pasta, tests/redesign-folder.test.mjs
```

O `redesign.patch` guarda só os arquivos já conhecidos pelo Git. Os arquivos novos do terceiro comando precisam de cópia à parte. Se outra tarefa tiver alterado arquivos depois deste relatório, confira `git status` antes do segundo comando.

```powershell
npm ci
```

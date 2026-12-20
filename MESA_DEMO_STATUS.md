# MESA: demonstração pública interativa

Registro local para retomada. Atualizado em 2026-12-20. Nada foi publicado, enviado ao GitHub nem gravado em commit.

## O que existe

- Rota pública `/demo`, aberta pelo botão "Visualização demo" da hero (`/`), com "Sem cadastro".
- Três percursos: tour simples (6 ações), tour completo (18 etapas em 3 capítulos, com índice) e exploração livre.
- Caso original "Último embarque", com Lia Campos, bilhete, registro, mapa e token criados para a demo.
- Guia com destaque do alvo, Voltar, Pular, Pausar, Retomar, Trocar tour e Sair.
- "O que faz?", com explicação sem executar e lista pesquisável. Inventário em `docs/demo/CONTROLES.md`.
- Mural em janela própria, com continuação na mesma aba se o navegador bloquear.

Rotas: `/demo`, `/demo/indice`, `/demo/areas`, `/demo/ficha`, `/demo/tabletop`, `/demo/mural`, `/demo/fim`.

## Decisões

1. A demo usa os componentes reais da ficha, dos dados e do mural com um cliente de dados falso, em memória. As regras de rolagem são as mesmas funções das Edge Functions, executadas no navegador.
2. `TabletopPage.jsx` está ligado ao Supabase global e em edição por outra tarefa. A demo tem um módulo próprio, que reaproveita câmera, gestos, marcações, dados e Painel do Mestre.
3. `/demo` fica fora do `AuthProvider`. A sessão de quem já entrou não é lida nem alterada.
4. O estado mínimo fica no `sessionStorage` da aba, com reserva em memória. "Sair" apaga tudo, inclusive preferências do mural ligadas à demo.
5. Host e janela do mural conversam por mensagens validadas por origem, janela e sessão.
6. O guia só avança por evento confirmado. Quem pula recebe o pré-requisito e a etapa fica marcada como pulada.

## Arquivos

Novos: `src/demo/**`, `scripts/demo-lab/**`, `tests/demo-case.test.mjs`, `docs/demo/CONTROLES.md` e este registro.

Alterados:

- `src/App.jsx`: rota `/demo/*` carregada sob demanda e separação da área privada em `PrivateApp`.
- `src/components/DemoLink.jsx` (criado pelo redesign): recebe o foco de volta quando a pessoa sai da demo.
- `src/mural/Chrome.jsx`: nome acessível em "Arquivo de pistas" e "Chamar atenção", que ficavam sem nome em telas pequenas. Vale também para o mural real.

## Diferenças em relação ao produto

- O áudio do rádio é um resultado roteirizado e aparece com qualquer rolagem. A tela avisa.
- Na demo o mural é sempre visto como jogador, mesmo com "Simular mestre" ligado.
- O mural abre em janela do navegador. No produto ele abre numa janela dentro do site.
- O Painel do Mestre é resumido. O combate é simulado, com Lia e um vigia, sem dano nem condições.
- O catálogo de itens, habilidades e rituais é pequeno e tem textos próprios.
- Envio de arquivos, exportação, exclusão, troca de origem, links externos e "Remover da cena" só mostram explicação.
- Paredes, lanternas, portas e barra de ferramentas personalizável não fazem parte da demo.

## Validação de 2026-12-20

| Verificação | Resultado |
| --- | --- |
| `node --test tests/demo-case.test.mjs` | 14 de 14 |
| `node scripts/demo-lab/flows.mjs` | 16 de 16 cenários, sem pedido externo nem erro no console |
| `node scripts/demo-lab/screens.mjs` | Sem problemas em 360, 768 e 1440 px, celular deitado e 720 × 450 (equivale a 200% em 1440 × 900) |
| `node scripts/demo-lab/controls.mjs` | Nenhum controle visível sem explicação própria na varredura |
| Build do Vite | Sem erro |
| `npm run lint` | 0 erros e 51 avisos, nenhum em arquivos da demo |
| `git diff --check` | Limpo |
| `npm test` | Não termina. Ver abaixo |

`npm test` trava em `private-image-persistence.test.mjs` e `low-egress-phase2-catalog.test.mjs`: os casos exibidos passam e o processo do arquivo não encerra. `tabletop-browser.test.mjs` falha em 1366 e 1920 px. Os três têm o mesmo resultado numa cópia limpa do último commit, sem nada da demo. Rodando sem o primeiro arquivo, com limite de tempo, 598 testes passaram.

As telas foram verificadas no Chrome com emulação de toque. Não houve teste em celular físico, Safari, Firefox ou leitor de tela.

## Isolamento

- O build de teste usa `https://supabase.invalid`. Todo pedido fora da origem local é recusado e registrado. Nos 16 cenários houve zero pedidos externos e zero WebSockets externos.
- `src/lib/supabase.js` ainda cria o cliente ao ser importado por componentes reais, mas não faz pedidos na demo.
- A hero não carrega o código da demo, do mural nem do Tabletop.

## Impacto de recursos

A demo não usa banco, Auth, Realtime, Storage nem Edge Functions. Há só arquivos estáticos da hospedagem, baixados ao abrir `/demo` (o código próprio tem cerca de 146 kB de JS e 19 kB de CSS antes da compressão, além dos componentes compartilhados).

## Pendências

- Revisão visual do Marcris e autorização para commit e publicação.
- Teste em celular físico.
- Contraste do selo "Treinado" (4,32:1) e do botão "Voltar" da ficha (4,01:1) abaixo de 4,5:1. São estilos do produto, deixados para a tarefa do redesign.
- Os três arquivos de teste antigos descritos acima.

## Como revisar

Em PowerShell, na pasta do projeto, um comando por vez:

```powershell
npm run dev
```

Abra o endereço mostrado no terminal e clique em "Visualização demo". Para repetir as verificações:

```powershell
node --test tests/demo-case.test.mjs
```

```powershell
node scripts/demo-lab/flows.mjs
```

```powershell
node scripts/demo-lab/screens.mjs
```

```powershell
node scripts/demo-lab/controls.mjs
```

As capturas ficam em `%TEMP%\mesa-demo-lab`.

Próxima tarefa: aplicar os ajustes que saírem da revisão visual.

# Visual e CSS

Dossiê de investigação: carvão, papel kraft e vermelho de evidência. Títulos em Lora, interface em Plex.

## Ordem de carga (a última vence)

1. Globais, em `src/main.jsx`: `base.css` (resto do Bootstrap), `styles.css`, `theme.css`, `brand/fonts.css`, `brand/tokens.css`, `brand/components.css`, `brand/motion.css`, `brand/modals.css`, `brand/screens/entry.css`, `shell.css`, `library.css`.
2. Da tela, importados pelo componente. O CSS de marca (`src/brand/screens/*.css`) vem **depois** do CSS próprio da tela e é importado por um módulo só. `tests/brand-cascade.test.mjs` confere.

Na ficha: `character-sheet.css` → `sheet-redesign.css` → `sheet-navigation.css` → `brand/screens/sheet.css`. O mesmo seletor costuma aparecer em mais de um: ache todos antes de editar e altere o último que define a propriedade.

```bash
git grep -n "\.nome-da-classe" -- 'src/**/*.css' | cut -c1-160
```

## Onde mexer

| Para mudar | Arquivo |
| --- | --- |
| Cor, fonte, vidro, cores de PV/PE/SAN e elementos | `src/brand/tokens.css` |
| Botão, etiqueta, fundo | `src/brand/components.css` |
| Janelas | `src/brand/modals.css`, `src/components/UI.jsx` |
| Movimento | `src/brand/motion.css`, `src/brand/motion.js` |
| Uma tela | `src/brand/screens/<tela>.css` |
| Tema da ficha por elemento | `src/brand/screens/sheet.css`, `src/components/character/sheet-theme.js` |

## O que preservar

- Use as variáveis; não escreva cor solta quando houver token. Vermelho em texto pequeno é `--brand-evidencia-texto` (contraste).
- Alvo de toque de 44 px, foco visível, `prefers-reduced-motion`, sem rolagem lateral em 360 px.
- Não divida nem reordene os arquivos de CSS da ficha: a cascata depende da ordem.

## Validar

Uma captura da tela alterada em computador e outra em 360 px. Rode `npm run -s test:foco -- brand` se mexeu em imports.

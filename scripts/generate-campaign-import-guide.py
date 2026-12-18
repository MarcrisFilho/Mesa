"""Gera public/docs/mesa-campanha-json.pdf, o guia de importação de NPCs e criaturas.

Uso: python scripts/generate-campaign-import-guide.py   (precisa de: pip install reportlab)
O exemplo do fim do guia vem de public/docs/mesa-campanha-exemplo.json, o mesmo arquivo
que o site oferece para download e que tests/campaign-import.test.mjs valida.
Se mudar o formato em src/domain/campaign-import.js, atualize este guia e gere de novo.
"""

import json
import os
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    KeepTogether,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = Path(__file__).resolve().parent.parent
EXAMPLE = ROOT / "public" / "docs" / "mesa-campanha-exemplo.json"
OUTPUT = ROOT / "public" / "docs" / "mesa-campanha-json.pdf"

# Fontes com acentos; sem DejaVu, cai para Helvetica/Courier (também cobrem português).
SANS, SANS_BOLD, MONO = "Helvetica", "Helvetica-Bold", "Courier"
for folder in ["/usr/share/fonts/truetype/dejavu", os.path.expanduser("~/.fonts")]:
    if Path(folder, "DejaVuSans.ttf").exists():
        pdfmetrics.registerFont(TTFont("DejaVu", str(Path(folder, "DejaVuSans.ttf"))))
        pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(Path(folder, "DejaVuSans-Bold.ttf"))))
        pdfmetrics.registerFont(TTFont("DejaVuMono", str(Path(folder, "DejaVuSansMono.ttf"))))
        SANS, SANS_BOLD, MONO = "DejaVu", "DejaVu-Bold", "DejaVuMono"
        break

RED = colors.HexColor("#a3302c")
INK = colors.HexColor("#17130e")
SOFT = colors.HexColor("#5b5244")
PAPER = colors.HexColor("#f3efe6")
LINE = colors.HexColor("#c9bfa9")

body = ParagraphStyle("body", fontName=SANS, fontSize=9.5, leading=13.5, textColor=INK, spaceAfter=5)
small = ParagraphStyle("small", parent=body, fontSize=8.5, leading=11.5, spaceAfter=0)
cell = ParagraphStyle("cell", parent=small)
cell_code = ParagraphStyle("cellcode", parent=small, fontName=MONO, fontSize=8)
h1 = ParagraphStyle("h1", fontName=SANS_BOLD, fontSize=22, leading=26, textColor=RED, spaceAfter=4)
h2 = ParagraphStyle("h2", fontName=SANS_BOLD, fontSize=14, leading=18, textColor=RED, spaceBefore=12, spaceAfter=6)
h3 = ParagraphStyle("h3", fontName=SANS_BOLD, fontSize=11, leading=14, textColor=INK, spaceBefore=8, spaceAfter=4)
lead = ParagraphStyle("lead", parent=body, fontSize=11, leading=15, textColor=SOFT)
code = ParagraphStyle(
    "code",
    fontName=MONO,
    fontSize=7.6,
    leading=9.6,
    textColor=INK,
    backColor=PAPER,
    borderColor=LINE,
    borderWidth=0.5,
    borderPadding=6,
    leftIndent=6,
    rightIndent=6,
    spaceBefore=4,
    spaceAfter=10,
    alignment=TA_LEFT,
)


def p(text, style=body):
    return Paragraph(text, style)


def c(text):
    return f'<font face="{MONO}">{text}</font>'


def table(rows, widths, header=True):
    data = []
    for i, row in enumerate(rows):
        data.append(
            [
                Paragraph(str(value), cell_code if (j == 0 and not (header and i == 0)) else cell)
                for j, value in enumerate(row)
            ]
        )
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    style = [
        ("GRID", (0, 0), (-1, -1), 0.4, LINE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), PAPER), ("FONTNAME", (0, 0), (-1, 0), SANS_BOLD)]
    t.setStyle(TableStyle(style))
    return t


def pre(text):
    return Preformatted(text, code)


W = A4[0] - 36 * mm
FIELD = [0.24 * W, 0.2 * W, 0.56 * W]


def fields(title, rows, note=None):
    block = [p(title, h3), table([["Campo", "Tipo", "Descrição"], *rows], FIELD)]
    if note:
        block += [Spacer(1, 3), p(note, small)]
    return KeepTogether(block)


story = [
    p("MESA · NPCs e criaturas por JSON", h1),
    p("Guia do formato <b>mesa-campanha</b>, versão 1. Feito para o mestre e para uma IA seguirem.", lead),
    Spacer(1, 4),
    p(
        "Com este formato você adiciona de uma vez a uma campanha <b>NPCs sem ficha</b> (figurantes e contatos), "
        "<b>NPCs com ficha</b> (aliados e antagonistas com atributos, perícias e ataques) e <b>criaturas</b> "
        "(ameaças com PV, defesa, ataques e poderes). Para itens, habilidades, rituais e maldições, use o outro "
        "formato, <b>mesa-homebrew</b>, na tela Homebrew."
    ),
    p("Como usar", h2),
    p("1. Na Central do Mestre da campanha, abra a aba <b>Personagens</b> ou a aba <b>Criaturas</b> e clique em <b>Importar JSON</b>."),
    p("2. Envie o arquivo .json (ou cole o texto). Um mesmo arquivo pode misturar NPCs e criaturas; tudo vai para esta campanha."),
    p(
        "3. O site valida tudo e mostra uma prévia. Entradas com erro aparecem em vermelho, com o campo exato e o "
        "motivo, e ficam de fora. Avisos (amarelo) não impedem a importação."
    ),
    p("4. Clique em <b>Importar</b>. Depois, cada ficha pode ser aberta e ajustada normalmente; retratos e tokens são adicionados no editor."),
    p("Instrução pronta para a IA", h2),
    p("Copie o texto abaixo para a IA, junto com este PDF e a descrição dos seus NPCs e criaturas:"),
    pre(
        "Você vai gerar um arquivo JSON no formato \"mesa-campanha\" versão 1, seguindo\n"
        "exatamente o guia em PDF anexado (sistema Ordem Paranormal RPG, site MESA).\n"
        "Regras:\n"
        "- Responda só com o JSON, sem comentários nem texto antes ou depois.\n"
        "- Cada entrada tem \"kind\": \"npc\" (sem ficha), \"npc_sheet\" (com ficha)\n"
        "  ou \"creature\" (criatura). Use só os campos listados para aquele kind.\n"
        "- Números sem aspas (2, não \"2\"); dados como texto (\"2d6+2\").\n"
        "- Use os valores exatos das listas do guia (ex.: \"size\": \"Grande\").\n"
        "- NEX só na sequência 5, 10, 15 ... 95, 99.\n"
        "- Escreva nomes e descrições em português.\n"
        "Crie: <descreva aqui os NPCs e criaturas>"
    ),
    p("Estrutura do arquivo", h2),
    p(f"Até 60 entradas e 1 MB por arquivo. Também é aceita só a lista, sem o envelope."),
    pre(
        "{\n"
        '  "format": "mesa-campanha",\n'
        '  "version": 1,\n'
        '  "entries": [\n'
        '    { "kind": "npc", "name": "Dona Celeste", "description": "..." },\n'
        '    { "kind": "npc_sheet", "name": "Agente Rui", "class": "combatente", "nex": 40 },\n'
        '    { "kind": "creature", "name": "Carniçal", "hp": 60, "defense": 16 }\n'
        "  ]\n"
        "}"
    ),
    p(
        f"O campo {c('kind')} também aceita em português: \"npc sem ficha\", \"npc com ficha\", \"criatura\". "
        "Qualquer campo fora da lista do kind gera erro, para nada se perder sem aviso.",
        small,
    ),
    fields(
        'NPC sem ficha · "kind": "npc"',
        [
            ["name", "texto, obrigatório", "Nome, até 90 caracteres."],
            ["description", "texto", "Quem é, em poucas linhas (até 2.000 caracteres)."],
            ["notes", "texto", "Anotações do mestre: segredos, ganchos, o que sabe (até 20.000)."],
        ],
    ),
    PageBreak(),
    p("NPC com ficha", h2),
    p(
        "Vira uma ficha completa de personagem, com valores livres (não passa pela criação guiada de pontos). "
        "Tudo é editável depois na ficha."
    ),
    fields(
        '"kind": "npc_sheet"',
        [
            ["name", "texto, obrigatório", "Nome, até 90 caracteres."],
            ["concept", "texto", "Conceito curto (até 1.000)."],
            ["class", "texto", "combatente, especialista ou ocultista. Omita para NPC sem classe."],
            ["nex", "inteiro", "5, 10, 15 ... 95 ou 99 (padrão 5)."],
            ["origin", "texto", "Nome da origem, ex.: \"Militar\" (só o nome; sem bônus automáticos)."],
            ["attributes", "objeto", "{\"agility\": 2, \"strength\": 3, \"intellect\": 1, \"presence\": 1, \"vigor\": 2}. Inteiros de 0 a 10; padrão 1. Aceita agilidade/força/intelecto/presença/vigor e AGI/FOR/INT/PRE/VIG."],
            ["skills", "objeto", "Perícia: treino. {\"luta\": \"veteran\", \"percepcao\": {\"training\": \"trained\", \"bonus\": 2}}. Treino: untrained, trained (+5), veteran (+10), expert (+15); aceita treinado/veterano. bonus soma ao total."],
            ["resources", "objeto", "{\"pv\": 30, \"pe\": 8, \"sanidade\": 20}: máximos fixos. Omitido: calculado pela classe, NEX e atributos (exige class)."],
            ["defense", "inteiro", "Defesa total fixa. Omitido: 10 + Agilidade."],
            ["movement", "inteiro", "Deslocamento em metros."],
            ["resistances", "objeto", "{\"sangue\": 5, \"balistico\": 2}."],
            ["attacks", "lista", "Ataques; veja abaixo."],
            ["abilities", "lista", "[{\"name\": \"...\", \"description\": \"...\"}]. Vão para as Observações da ficha."],
            ["personality / objective", "texto", "Personalidade e objetivo (até 2.000 cada)."],
            ["history / appearance / notes", "texto", "História, aparência e observações."],
        ],
        "Sobrevivente não é importado (a classe exige escolhas guiadas); crie pelo botão Criar NPC.",
    ),
    fields(
        "Ataque do NPC com ficha (cada item de attacks)",
        [
            ["name", "texto, obrigatório", "Nome do ataque."],
            ["damage", "dados", "Ex.: \"1d10+3\"."],
            ["damage_type", "texto", "Ex.: Corte, Balístico, Sangue."],
            ["attack_kind", "texto", "melee (Luta) ou ranged (Pontaria): define a perícia do teste."],
            ["range", "texto", "Ex.: Curto, Médio."],
            ["critical_threshold", "inteiro 2–20", "Margem de ameaça (padrão 20)."],
            ["critical_multiplier", "inteiro 1–10", "Multiplicador (padrão 2)."],
        ],
    ),
    KeepTogether([p("Perícias aceitas", h3), p(
        "acrobacia, adestramento, artes, atletismo, atualidades, ciencias, crime, diplomacia, enganacao, fortitude, "
        "furtividade, iniciativa, intimidacao, intuicao, investigacao, luta, medicina, ocultismo, percepcao, "
        "pilotagem, pontaria, profissao, reflexos, religiao, sobrevivencia, tatica, tecnologia, vontade "
        "(acentos e maiúsculas são aceitos).",
        small,
    )]),
    p("Criatura", h2),
    p("Gera a mesma ficha do assistente Criar criatura e pode ser reaberta nele para editar."),
    fields(
        '"kind": "creature"',
        [
            ["name", "texto, obrigatório", "Nome, até 90 caracteres."],
            ["type", "texto", "Ex.: Criatura paranormal, Pessoa, Animal, Cultista, Ocultista, Aberração (padrão Criatura paranormal)."],
            ["size", "texto", "Minúsculo, Pequeno, Médio (padrão), Grande, Enorme ou Colossal."],
            ["vd", "inteiro", "Valor de desafio (padrão 20)."],
            ["element / secondary_element", "texto", "sangue, morte, conhecimento, energia ou medo."],
            ["attributes", "objeto", "{\"agi\": 2, \"for\": 3, \"int\": 0, \"pre\": 1, \"vig\": 3}, de 0 a 100 (padrão 1). Aceita nomes por extenso."],
            ["hp / defense / movement", "inteiro", "PV máximo (padrão 20), Defesa (padrão 12), deslocamento em metros (padrão 9)."],
            ["alternative_movement", "lista", "[{\"type\": \"Voo\", \"meters\": 12}]. Tipos comuns: Escalada, Natação, Voo, Escavação."],
            ["senses", "lista de textos", "Ex.: [\"Faro\", \"Visão no escuro\"]."],
            ["resistances", "objeto", "Tipo: valor. {\"sangue\": 10, \"dano\": 5}. dano = todos os tipos."],
            ["immunities / vulnerabilities", "lista", "Tipos de dano, ex.: [\"impacto\", \"corte\"]."],
            ["immunities_note / vulnerabilities_note", "texto", "Observação livre (ex.: \"condições de medo\")."],
            ["presence", "objeto", "Presença perturbadora: {\"dt\": 18, \"damage\": \"2d6\", \"nex_immune\": 30}."],
            ["tests", "objeto", "Ajuste das perícias básicas Percepção, Iniciativa, Fortitude, Reflexos e Vontade: {\"percepcao\": {\"attribute\": \"pre\", \"bonus\": 5, \"extra_dice\": 0}}."],
            ["extra_skills", "lista", "[{\"name\": \"Atletismo\", \"attribute\": \"for\", \"bonus\": 8}]. attribute é obrigatório para perícias fora de Luta, Pontaria, Atletismo, Acrobacia, Furtividade, Intimidação, Enganação, Ocultismo, Investigação e Sobrevivência."],
            ["attacks", "lista", "Ataques; veja abaixo."],
            ["abilities", "lista", "Habilidades: [{\"name\": \"Frenesi\", \"description\": \"...\"}]."],
            ["powers", "lista", "Poderes: [{\"name\", \"element\", \"cost\", \"action\", \"description\", \"damage\", \"damage_type\", \"dt\"}]."],
            ["appearance / behavior / history", "texto", "Aparência, comportamento em combate e história."],
        ],
    ),
    fields(
        "Ataque da criatura (cada item de attacks)",
        [
            ["name", "texto, obrigatório", "Nome do ataque."],
            ["kind", "texto", "Corpo a corpo (padrão) ou À distância."],
            ["range", "texto", "Ex.: Corpo a corpo, Curto (9 m), Médio (18 m)."],
            ["attribute", "texto", "Atributo dos dados do teste: agi, for, int, pre ou vig (padrão: o maior entre for e agi; à distância, agi)."],
            ["bonus", "inteiro", "Bônus do teste de ataque."],
            ["extra_dice", "inteiro", "Dados a mais no teste."],
            ["damage", "dados", "Ex.: \"2d6+4\" (padrão 1d6)."],
            ["damage_type", "texto", "corte, impacto, perfuração, balístico, fogo, frio, eletricidade, químico, mental, sangue, morte, conhecimento, energia ou medo."],
            ["element", "texto", "Elemento do ataque, se houver."],
            ["critical_threshold / critical_multiplier", "inteiro", "Margem (2–20, padrão 20) e multiplicador (padrão 2)."],
        ],
    ),
    p("Erros comuns", h2),
    table(
        [
            ["Erro na prévia", "Como corrigir"],
            ["não é um JSON válido", "Vírgula sobrando, aspas simples ou comentários. JSON só aceita aspas duplas."],
            ["campo desconhecido", "O campo não existe para aquele kind; a mensagem lista os aceitos."],
            ["deve ser um número (sem aspas)", "Use 2, não \"2\"."],
            ["X não existe. Use: ...", "Use exatamente um valor da lista indicada."],
            ["use um NEX da sequência", "NEX só 5, 10, 15 ... 95 ou 99."],
            ["sem \"class\", informe o máximo", "NPC com ficha sem classe precisa de resources com pv, pe e sanidade."],
        ],
        [0.36 * W, 0.64 * W],
    ),
    p("O que não entra pelo arquivo", h3),
    p(
        "Retratos, tokens e o segredo do mestre das fichas são adicionados depois, no editor. Itens, habilidades e "
        "rituais com efeitos automáticos são do formato mesa-homebrew."
    ),
    PageBreak(),
    p("Exemplo completo", h2),
    p("Este é o mesmo arquivo do botão <b>Exemplo .json</b> no site. Ele importa sem erros."),
]

example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
for entry in example["entries"]:
    story.append(KeepTogether([pre(json.dumps(entry, ensure_ascii=False, indent=2))]))


def page(canvas, doc):
    canvas.saveState()
    canvas.setFont(SANS, 7.5)
    canvas.setFillColor(SOFT)
    canvas.drawString(18 * mm, 10 * mm, "MESA · formato mesa-campanha v1")
    canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"página {doc.page}")
    canvas.setStrokeColor(RED)
    canvas.setLineWidth(2)
    canvas.line(18 * mm, A4[1] - 12 * mm, A4[0] - 18 * mm, A4[1] - 12 * mm)
    canvas.restoreState()


doc = SimpleDocTemplate(
    str(OUTPUT),
    pagesize=A4,
    leftMargin=18 * mm,
    rightMargin=18 * mm,
    topMargin=18 * mm,
    bottomMargin=16 * mm,
    title="MESA - Guia de importação de NPCs e criaturas (JSON)",
    author="MESA",
    subject="Formato mesa-campanha versão 1",
)
doc.build(story, onFirstPage=page, onLaterPages=page)
print(f"Gerado: {OUTPUT.relative_to(ROOT)}")

"""Gera public/docs/mesa-homebrew-json.pdf, o guia do formato de importação de Homebrew.

Uso: python scripts/generate-homebrew-import-guide.py   (precisa de: pip install reportlab)
O exemplo do fim do guia vem de public/docs/mesa-homebrew-exemplo.json, o mesmo arquivo
que o site oferece para download e que tests/homebrew-import.test.mjs valida.
Se mudar o formato em src/domain/homebrew-import.js, atualize este guia e gere de novo.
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
EXAMPLE = ROOT / "public" / "docs" / "mesa-homebrew-exemplo.json"
OUTPUT = ROOT / "public" / "docs" / "mesa-homebrew-json.pdf"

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

story = []
story += [
    p("MESA · Homebrew por arquivo JSON", h1),
    p("Guia do formato <b>mesa-homebrew</b>, versão 1. Feito para o mestre e para uma IA seguirem.", lead),
    Spacer(1, 4),
    p(
        "Com este formato você adiciona de uma vez vários <b>itens, equipamentos, armas, habilidades, poderes, "
        "rituais, maldições e modificações</b> ao Homebrew do MESA, já com números, dados e efeitos automáticos na "
        "ficha. Uma IA pode ler este guia e transformar uma lista de ideias num arquivo pronto para importar."
    ),
    p("Como usar", h2),
    p("1. No site, abra <b>Homebrew</b> e clique em <b>Importar JSON</b> (ou, na campanha, aba Homebrew, <b>Importar JSON</b>)."),
    p("2. Escolha onde guardar: sua biblioteca pessoal ou uma campanha sua (e quem vê, na campanha)."),
    p("3. Envie o arquivo .json (ou cole o texto). O site valida tudo e mostra uma prévia, entrada por entrada."),
    p(
        "4. Entradas com erro aparecem em vermelho com o campo exato e o motivo; elas ficam de fora. Avisos (amarelo) "
        "não impedem a importação. Clique em <b>Importar</b> para salvar as válidas, todas de uma vez."
    ),
    p("5. Depois de importadas, as criações podem ser editadas normalmente no Homebrew, e aparecem na aba Homebrew das fichas."),
    p("Instrução pronta para a IA", h2),
    p("Copie o texto abaixo para a IA, junto com este PDF e a sua lista de ideias:"),
    pre(
        "Você vai gerar um arquivo JSON no formato \"mesa-homebrew\" versão 1, seguindo\n"
        "exatamente o guia em PDF anexado (sistema Ordem Paranormal RPG, site MESA).\n"
        "Regras:\n"
        "- Responda só com o JSON, sem comentários nem texto antes ou depois.\n"
        "- Use apenas os campos listados no guia para cada \"type\"; nada de campos novos.\n"
        "- Números sem aspas (2, não \"2\"); dados como texto (\"2d6+2\").\n"
        "- Use os valores exatos das listas do guia (ex.: \"category\": \"II\").\n"
        "- Todo bônus mecânico vira um item em \"effects\" (ou \"toggle_effects\" para\n"
        "  bônus que o jogador liga e desliga); o texto explica, o efeito calcula.\n"
        "- Escreva nomes e descrições em português.\n"
        "Crie as seguintes criações: <cole aqui sua lista>"
    ),
    p("Estrutura do arquivo", h2),
    p(
        f"O arquivo é um objeto com três campos. {c('entries')} é a lista de criações (no máximo 100 por arquivo, "
        "até 1 MB). Também é aceita só a lista, sem o envelope."
    ),
    pre(
        "{\n"
        '  "format": "mesa-homebrew",\n'
        '  "version": 1,\n'
        '  "source": "opcional: de onde veio (ignorado)",\n'
        '  "entries": [\n'
        '    { "type": "item", "name": "Corda Abençoada", "description": "..." },\n'
        '    { "type": "ability", "name": "Reflexos Treinados", "effects": [ ... ] }\n'
        "  ]\n"
        "}"
    ),
    KeepTogether([p("Campos comuns a todos os tipos", h2), table(
        [
            ["Campo", "Tipo", "Descrição"],
            ["type", "texto, obrigatório", "weapon, equipment, item, ritual, ability, power, curse ou modification. "
             "Também aceita em português: arma, equipamento, item, ritual, habilidade, poder, maldição, modificação."],
            ["name", "texto, obrigatório", "Nome, até 120 caracteres."],
            ["description", "texto", "O que faz, como funciona, quando usar (até 10.000 caracteres). Em rituais é o efeito da versão básica."],
            ["element", "texto", "morte, sangue, conhecimento, energia, medo ou realidade. Omita se não tiver elemento."],
            ["secondary_elements", "lista de textos", "Até 5 elementos extras, mesma lista acima."],
            ["link", "texto", "Vínculo opcional: origem, classe ou trilha (ex.: \"Trilha Aniquilador\")."],
            ["notes", "texto", "Anotações extras do mestre."],
            ["effects", "lista de efeitos", "Bônus automáticos na ficha. Veja a seção Efeitos automáticos."],
        ],
        FIELD,
    )]),
    p("Campos por tipo", h2),
    p("Qualquer campo fora da lista do tipo gera erro, para evitar que um dado se perca sem aviso.", small),
]

TYPE_TABLES = [
    (
        'Arma · "type": "weapon"',
        [
            ["damage", "dados", "Dano base, ex.: \"1d8\", \"2d6+1\"."],
            ["damage_type", "texto", "Corte, Impacto, Perfuração, Balístico, Fogo, Eletricidade, Químico, Mental, Sangue, Morte, Conhecimento, Energia, Medo..."],
            ["critical_threshold", "inteiro 2–20", "Margem de ameaça (padrão 20). Ex.: 19 = crítico em 19 ou 20."],
            ["critical_multiplier", "inteiro 1–10", "Multiplicador do crítico (padrão 2)."],
            ["weapon_type", "texto", "corpo_a_corpo, arremesso, disparo ou fogo."],
            ["proficiency", "texto", "simples, tatica ou pesada."],
            ["range", "texto", "Corpo a corpo, Curto, Médio, Longo ou Extremo."],
            ["category", "texto", "\"0\", \"I\", \"II\", \"III\" ou \"IV\"."],
            ["ammunition_type", "texto", "balas_curtas, balas_longas, cartuchos, flechas, combustivel ou foguete."],
        ],
        "Efeitos de ataque e dano declarados numa arma valem só para os ataques com ela.",
    ),
    (
        'Equipamento · "type": "equipment"',
        [
            ["category", "texto", "\"0\" a \"IV\"."],
            ["slots", "número ≥ 0", "Espaços que ocupa."],
            ["weight", "número ≥ 0", "Peso (opcional)."],
            ["equipment_type", "texto", "geral (padrão), acessorio, municao ou protecao."],
            ["armor_type", "texto", "Só com protecao: light (leve, padrão), heavy (pesada) ou shield (escudo)."],
            ["ammunition_type", "texto", "Só com municao: mesma lista das armas."],
        ],
        "Uma proteção homebrew não ganha Defesa sozinha: declare o bônus com um efeito "
        f"{c('defense')} / {c('base')}. Efeitos de equipamentos só valem quando o item está equipado.",
    ),
    (
        'Item · "type": "item"',
        [
            ["category", "texto", "\"0\" a \"IV\"."],
            ["uses", "inteiro ≥ 0", "Quantidade de usos (consumíveis)."],
            ["weight", "número ≥ 0", "Peso (opcional)."],
            ["equipment_type", "texto", "geral, acessorio, municao ou protecao (como no equipamento)."],
            ["armor_type / ammunition_type", "texto", "Mesmas regras do equipamento."],
        ],
        None,
    ),
    (
        'Ritual · "type": "ritual"',
        [
            ["circle", "inteiro 1–4", "Círculo (padrão 1)."],
            ["cost_pe", "número ≥ 0", "Custo em PE. Se omitido, usa o sugerido: 1º=1, 2º=3, 3º=6, 4º=10."],
            ["execution", "texto", "Padrão, Movimento, Completa, Reação ou Livre."],
            ["range", "texto", "Pessoal, Toque, Curto, Médio, Longo, Extremo ou Ilimitado."],
            ["target", "texto", "Alvo ou área, ex.: \"1 ser\", \"cone de 6 m\"."],
            ["duration", "texto", "Instantânea, Cena, Sustentada, Definida ou Permanente."],
            ["resistance", "texto", "Ex.: \"Vontade anula\", \"Reflexos reduz à metade\"."],
            ["rolls", "lista", "Botões de dado da versão básica: [{\"label\": \"Dano\", \"dice\": \"2d6+2\"}]. label padrão: Rolagem."],
            ["versions", "lista", "Versões extras: [{\"version\": \"discente\", \"description\": \"...\", \"extra_pe\": 2, \"roll\": {\"label\": \"Dano\", \"dice\": \"4d6\"}}]. version: discente, verdadeiro ou outra. roll e extra_pe são opcionais."],
        ],
        None,
    ),
    (
        'Habilidade e poder · "type": "ability" ou "power"',
        [
            ["ability_type", "texto", "Classe, Trilha, Origem, Geral ou Paranormal."],
            ["activation", "texto", "Passiva, Padrão, Movimento, Reação, Livre ou Completa."],
            ["cost_pe", "número ≥ 0", "Custo em PE, se tiver."],
            ["duration", "texto", "Ex.: Cena, Instantânea."],
            ["prerequisites", "texto", "Pré-requisitos, ex.: \"Agilidade 2, treinado em Luta\"."],
            ["limitations", "lista de textos", "Limitações, uma por item."],
            ["toggle_effects", "lista de efeitos", "Efeitos que o jogador liga e desliga na ficha (começam desligados). Use para poderes ativados, posturas, fúrias."],
        ],
        f"Em {c('effects')} ficam os bônus passivos, sempre ligados.",
    ),
    (
        'Maldição · "type": "curse"',
        [
            ["application", "texto", "Arma, Proteção, Acessório ou Qualquer item."],
            ["cost_pe", "número ≥ 0", "Custo em PE para ativar (opcional)."],
            ["restrictions", "texto", "Restrições de uso, em texto."],
            ["weapon_effects", "objeto", "Mudanças automáticas na arma amaldiçoada. Veja a tabela weapon_effects."],
        ],
        f"Os {c('effects')} de uma maldição valem para quem usa o item ao qual ela está ligada.",
    ),
    (
        'Modificação · "type": "modification"',
        [
            ["applies_to", "lista", "Em que pode ser aplicada: [\"weapon\"], [\"equipment\"], [\"item\"] ou combinações. Vazio ou omitido = qualquer item."],
            ["restrictions", "texto", "Ex.: \"Só armas de fogo\"."],
            ["weapon_effects", "objeto", "Mudanças automáticas na arma modificada (só funcionam em armas)."],
        ],
        None,
    ),
]
for title, rows, note in TYPE_TABLES:
    block = [p(title, h3), table([["Campo", "Tipo", "Descrição"], *rows], FIELD)]
    if note:
        block.append(Spacer(1, 3))
        block.append(p(note, small))
    story.append(KeepTogether(block))

story += [
    p("weapon_effects (maldições e modificações)", h3),
    table(
        [
            ["Campo", "Tipo", "Efeito no ataque com a arma"],
            ["attack_bonus", "inteiro", "Bônus no teste de ataque."],
            ["extra_base_dice", "inteiro", "Dados a mais do mesmo tipo do dano da arma (1 = 1d8 vira 2d8)."],
            ["damage_flat", "inteiro", "Dano fixo a mais."],
            ["extra_damage_dice", "dados", "Dano extra em dados, ex.: \"1d6\"."],
            ["extra_damage_type", "texto", "Tipo do dano extra, ex.: \"Sangue\"."],
            ["extra_damage_on_critical", "true/false", "O dano extra é multiplicado no crítico."],
            ["damage_type", "texto", "Novo tipo de dano da arma."],
            ["critical_threat", "inteiro", "Margem de ameaça a mais (1 = crítico um número antes)."],
            ["critical_multiplier", "inteiro", "Multiplicador de crítico a mais."],
            ["range_steps", "inteiro", "Passos de alcance (+1 = Curto vira Médio)."],
            ["automatic", "true/false", "Torna a arma automática (libera Rajada)."],
        ],
        FIELD,
    ),
    PageBreak(),
    p("Efeitos automáticos", h2),
    p(
        f"Cada efeito é um objeto que soma, subtrai ou ajusta um número da ficha. Só {c('target')}, {c('key')} e "
        f"{c('value')} são obrigatórios; o resto tem valor padrão."
    ),
    pre('{ "target": "skill", "key": "luta", "operation": "add", "value": 2, "label": "Lâmina equilibrada" }'),
    table(
        [
            ["Campo", "Padrão", "Descrição"],
            ["target", "obrigatório", "O que muda: attribute, skill, defense, attack, damage, movement, resource_max ou resistance."],
            ["key", "obrigatório", "Qual deles. Veja a tabela de chaves."],
            ["value", "obrigatório", "Número (sem aspas). Para penalidade use operation subtract com valor positivo."],
            ["operation", "add", "add (soma), subtract (subtrai), multiply, replace (substitui), minimum (piso) ou maximum (teto)."],
            ["label", "nome da criação", "Nome que aparece na explicação do cálculo."],
            ["trigger", "always", "always (sempre) ou equipped (só equipado). Outros gatilhos só valem se a ficha os confirmar."],
            ["duration", "until_removed", "instant, round, turn, scene, session, second ou until_removed."],
            ["duration_amount", "-", "Quantidade da duração (inteiro), ex.: 3 rodadas."],
            ["stacking", "stack", "stack (soma com outros), highest (só o maior), lowest ou replace."],
            ["bonus_type", "homebrew", "Grupo de acumulação; bônus do mesmo tipo seguem a regra de stacking."],
            ["priority", "0", "Ordem de aplicação, de -1000 a 1000."],
            ["active", "true", "Se começa ligado. Em toggle_effects o jogador liga na ficha."],
            ["conditions", "[]", "Condições: [{\"target\": \"attribute\", \"key\": \"agility\", \"comparison\": \"gte\", \"value\": 3}]. comparison: eq, ne, gt, gte, lt, lte."],
        ],
        [0.2 * W, 0.17 * W, 0.63 * W],
    ),
    p("Chaves de cada alvo", h3),
    table(
        [
            ["target", "key aceitas", "Observação"],
            ["attribute", "agility, strength, intellect, presence, vigor", "Também aceita agilidade, força, intelecto, presença, AGI, FOR, INT, PRE, VIG."],
            ["skill", "acrobacia, adestramento, artes, atletismo, atualidades, ciencias, crime, diplomacia, enganacao, fortitude, furtividade, iniciativa, intimidacao, intuicao, investigacao, luta, medicina, ocultismo, percepcao, pilotagem, pontaria, profissao, reflexos, religiao, sobrevivencia, tatica, tecnologia, vontade",
             "Acentos e maiúsculas são normalizados (\"Percepção\" vira percepcao). Especiais: test:agility (todos os testes de Agilidade, idem para os outros atributos) e equipment_dc (DT de itens paranormais)."],
            ["defense", "base", "Defesa."],
            ["resource_max", "pv, pe, sanidade", "Máximo de PV, PE e Sanidade (aceita san)."],
            ["attack", "melee, ranged", "Teste de ataque corpo a corpo ou à distância. Numa arma, vale só para ela."],
            ["damage", "melee, ranged", "Dano corpo a corpo ou à distância. Numa arma, vale só para ela."],
            ["movement", "base", "Deslocamento, em metros."],
            ["resistance", "tipo de dano", "Ex.: sangue, morte, mental, quimico, fogo, damage (qualquer dano)."],
        ],
        [0.16 * W, 0.42 * W, 0.42 * W],
    ),
    p(
        "Chaves fora destas listas (ex.: uma perícia nova) são aceitas com aviso: só têm efeito se a ficha tiver "
        "aquela chave.",
        small,
    ),
    p("Regras de validação e erros comuns", h2),
    table(
        [
            ["Erro na prévia", "Como corrigir"],
            ["não é um JSON válido", "Vírgula sobrando no fim de uma lista, aspas simples ou comentários. JSON só aceita aspas duplas e não aceita comentários."],
            ["campo desconhecido", "O campo não existe para aquele type. Confira a tabela do tipo; a mensagem lista os aceitos."],
            ["deve ser um número (sem aspas)", "Use 2, não \"2\"."],
            ["valor X não existe. Use um destes", "Use exatamente um valor da lista (ex.: category \"II\", não \"2\")."],
            ["não é uma expressão de dados válida", "Use NdM ou NdM+K, ex.: \"1d8\", \"2d6+2\", \"3d4-1\"."],
            ["só vale com equipment_type", "armor_type exige protecao; ammunition_type exige municao (exceto em armas)."],
            ["dados extras não entram por efeito", "Para dano extra em dados use weapon_effects (maldição/modificação) ou rolls (ritual)."],
        ],
        [0.36 * W, 0.64 * W],
    ),
    p("Limites", h3),
    p(
        "Até 100 criações e 1 MB por arquivo. Textos de até 10.000 caracteres; nomes até 120. Imagens não entram "
        "pelo arquivo: adicione depois no editor. NPCs e criaturas não são importados por este formato."
    ),
    PageBreak(),
    p("Exemplo completo", h2),
    p(
        "Este é o mesmo arquivo do botão <b>Exemplo .json</b> no site. Ele importa sem erros e mostra todos os tipos."
    ),
]

example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
for entry in example["entries"]:
    text = json.dumps(entry, ensure_ascii=False, indent=2)
    story.append(KeepTogether([pre(text)]))


def page(canvas, doc):
    canvas.saveState()
    canvas.setFont(SANS, 7.5)
    canvas.setFillColor(SOFT)
    canvas.drawString(18 * mm, 10 * mm, "MESA · formato mesa-homebrew v1")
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
    title="MESA - Guia de importação de Homebrew (JSON)",
    author="MESA",
    subject="Formato mesa-homebrew versão 1",
)
doc.build(story, onFirstPage=page, onLaterPages=page)
print(f"Gerado: {OUTPUT.relative_to(ROOT)}")

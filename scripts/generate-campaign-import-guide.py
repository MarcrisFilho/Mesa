"""Gera public/docs/mesa-campanha-json.pdf, o guia de importação de NPCs e criaturas.

Uso: python scripts/generate-campaign-import-guide.py   (precisa de: pip install reportlab)
O exemplo do fim do guia vem de public/docs/mesa-campanha-exemplo.json, o mesmo arquivo
que o site oferece para download e que tests/campaign-import-v2.test.mjs valida.
Os catálogos vêm das migrações, por scripts/export-import-catalog.mjs (precisa de Node).
Se mudar o formato em src/domain/campaign-import*.js, atualize este guia e gere de novo.
"""

import json
import os
import subprocess
import textwrap
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab import rl_config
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

# Saída binária: em ASCII, o Git trataria o PDF como texto e trocaria as quebras de linha no Windows.
rl_config.useA85 = 0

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
h2 = ParagraphStyle("h2", fontName=SANS_BOLD, fontSize=14, leading=18, textColor=RED, spaceBefore=12, spaceAfter=6, keepWithNext=1)
h3 = ParagraphStyle("h3", fontName=SANS_BOLD, fontSize=11, leading=14, textColor=INK, spaceBefore=8, spaceAfter=4, keepWithNext=1)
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


CATALOG = json.loads(
    subprocess.run(
        ["node", "scripts/export-import-catalog.mjs"], cwd=ROOT, check=True, capture_output=True, encoding="utf-8"
    ).stdout
)
example = json.loads(EXAMPLE.read_text(encoding="utf-8"))


def compact(value, width=96, pad=0):
    """JSON legível: o que cabe em uma linha fica em uma linha."""
    line = json.dumps(value, ensure_ascii=False)
    if not isinstance(value, (dict, list)) or len(line) + pad <= width:
        return line
    inner = " " * (pad + 2)
    if isinstance(value, dict):
        rows = [f"{inner}{json.dumps(k, ensure_ascii=False)}: {compact(v, width, pad + 2)}" for k, v in value.items()]
        return "{\n" + ",\n".join(rows) + "\n" + " " * pad + "}"
    return "[\n" + ",\n".join(inner + compact(v, width, pad + 2) for v in value) + "\n" + " " * pad + "]"


def wrap_line(line, width=108):
    """Texto longo do exemplo quebra só na página; o arquivo baixado tem o JSON exato."""
    return textwrap.wrap(line, width, subsequent_indent="      ", break_long_words=False) if len(line) > width else [line]


def names(values):
    return ", ".join(escape(str(value)) for value in values)


def sample(value):
    return pre("\n".join(part for line in compact(value).split("\n") for part in wrap_line(line)))


def block(title, text, style=small):
    return [p(title, h3), p(text, style), Spacer(1, 4)]


story = [
    p("MESA · NPCs, fichas completas e criaturas por JSON", h1),
    p("Guia do formato <b>mesa-campanha</b>, versão 2. Feito para o mestre e para uma IA seguirem.", lead),
    Spacer(1, 4),
    p(
        "Um arquivo pode trazer, misturados, <b>NPCs sem ficha</b>, <b>NPCs com ficha completa</b> (trilha, evolução, "
        "inventário, armas modificadas, habilidades, rituais, condições e segredos) e <b>criaturas</b>. Arquivos da "
        "versão 1 continuam aceitos sem nenhuma mudança."
    ),
    p("Como usar", h2),
    p("1. Na Central do Mestre, aba <b>Personagens</b> ou <b>Criaturas</b>, clique em <b>Importar JSON</b>."),
    p("2. Envie o arquivo .json ou cole o texto. O site confere tudo contra os catálogos do MESA."),
    p(
        "3. Veja a prévia. Vermelho é erro: a entrada fica de fora, com o campo exato e o motivo. Amarelo é aviso e não "
        "impede. Abra <b>O que será importado</b> para conferir a ficha."
    ),
    p("4. Clique em <b>Importar</b>. A gravação é tudo ou nada: se algo falhar, nenhum personagem fica pela metade."),
    p("Instrução pronta para a IA", h2),
    p("Copie o texto abaixo para a IA, junto com este PDF e a descrição dos personagens:"),
    pre(
        'Gere um arquivo JSON no formato "mesa-campanha" versão 2, seguindo exatamente\n'
        "o guia em PDF anexado (sistema Ordem Paranormal RPG, site MESA). Regras:\n"
        "- Responda só com o JSON, sem comentários nem texto antes ou depois.\n"
        "- Use só os campos do guia. Números sem aspas; dados como texto (\"2d6+2\").\n"
        "- Conteúdo oficial: cite o nome exatamente como está nos catálogos do guia.\n"
        "  O que não estiver no catálogo é personalizado: descreva por completo.\n"
        "- Os valores de atributos, perícias, recursos e defesa são FINAIS, já com todos\n"
        "  os bônus da evolução. O site não soma de novo.\n"
        "- Em \"evolution\", registre a escolha de cada marco até o NEX da ficha.\n"
        "- Não repita em \"abilities\" o que classe, trilha, origem ou evolução já dão.\n"
        "- Não repita em \"attacks\" uma arma do inventário: ela já gera o ataque.\n"
        "- Omita pv, pe, sanidade e defense para o site calcular; informe só se a\n"
        "  história pedir um valor próprio.\n"
        "- Informação que os jogadores não podem ver vai em \"secrets\".\n"
        "Crie: <descreva aqui os personagens e criaturas>"
    ),
    p("Estrutura do arquivo", h2),
    p("Até 60 entradas, 100 definições homebrew e 1 MB por arquivo."),
    pre(
        "{\n"
        '  "format": "mesa-campanha",\n'
        '  "version": 2,\n'
        '  "homebrew": [ { "id": "minha-arma", "type": "weapon", "name": "..." } ],\n'
        '  "entries": [\n'
        '    { "kind": "npc", "name": "Dona Celeste", "description": "..." },\n'
        '    { "kind": "npc_sheet", "name": "Dante", "class": "combatente", "nex": 25 },\n'
        '    { "kind": "creature", "name": "Carniçal", "hp": 60, "defense": 16 }\n'
        "  ]\n"
        "}"
    ),
    p(
        f"{c('homebrew')} é opcional. {c('kind')} também aceita \"npc sem ficha\", \"npc com ficha\" e \"criatura\". "
        "Campo fora da lista gera erro, para nada se perder sem aviso. Nomes aceitam ou não acentos e maiúsculas.",
        small,
    ),
    p("Como o site trata os valores", h2),
    table(
        [
            ["Situação", "Resultado"],
            ["Atributos e perícias", "São os valores finais. A evolução só registra as escolhas; nada soma duas vezes."],
            ["Recurso omitido", "Calculado por classe, NEX, atributos e itens. Exige class e NEX até 95 (no 99, informe o máximo)."],
            ["Recurso informado", "É o máximo final, já com itens. A ficha passa a usar valor manual."],
            ["Defesa omitida", "Calculada por Agilidade, proteções e efeitos."],
            ["Defesa informada", "Se for diferente do cálculo, o valor fica fixo e a prévia avisa."],
            ["Marco da evolução sem escolha", "A prévia avisa; o marco fica sem a escolha e o resto entra."],
            ["Escolha fora da regra", "Só avisa (pré-requisito, limite de categoria, círculo). O mestre decide."],
            ["Nome que não existe no catálogo", "Erro, com sugestões parecidas."],
        ],
        [0.34 * W, 0.66 * W],
    ),
    fields(
        'NPC sem ficha · "kind": "npc"',
        [
            ["name", "texto, obrigatório", "Nome, até 90 caracteres."],
            ["description", "texto", "Quem é (até 4.000). Só o mestre vê."],
            ["notes", "texto", "Anotações do mestre (até 20.000)."],
            ["portrait_asset_id / token_asset_id", "texto", "Id de uma imagem que já está nesta campanha do MESA. Imagem de fora é ignorada e não bloqueia. Links da internet não são aceitos."],
        ],
    ),
    PageBreak(),
    p('NPC com ficha · "kind": "npc_sheet"', h2),
    fields(
        "Identidade",
        [
            ["name", "texto, obrigatório", "Nome, até 90 caracteres."],
            ["concept", "texto", "Conceito curto (até 1.000)."],
            ["class", "texto", "combatente, especialista, ocultista ou sobrevivente. Omita para NPC sem classe."],
            ["nex", "inteiro", "5, 10, 15 ... 95 ou 99 (padrão 5). Sobrevivente usa 0."],
            ["specialization", "texto", "Só e sempre para sobrevivente: durao, esperto ou esoterico."],
            ["trail", "texto", "Trilha principal, a partir do NEX 10."],
            ["origin", "texto ou objeto", "Nome de uma origem oficial, ou objeto (veja Origem)."],
            ["level", "inteiro", "Regra opcional de nível separado do NEX. Não combina com trail nem evolution e exige resources com pv, pe e sanidade. Omita na regra normal."],
            ["rank", "texto", f"Patente: {names(CATALOG['ranks'])}. Omita para quem não é da Ordem."],
            ["affinity", "texto", "sangue, morte, conhecimento, energia, medo ou realidade. Omitida, vem da evolução."],
            ["age", "inteiro", "Idade."],
            ["codename, prestige, credit_limit, pe_per_round, special_movement", "texto ou número", "O MESA não tem campo próprio: vão para as Observações, com aviso."],
        ],
    ),
    fields(
        "Atributos, perícias e proficiências",
        [
            ["attributes", "objeto", "{\"agility\": 3, \"strength\": 2, \"intellect\": 1, \"presence\": 1, \"vigor\": 2}, finais, padrão 1. Aceita agilidade/força/intelecto/presença/vigor e AGI/FOR/INT/PRE/VIG. Forma completa: {\"base\": 3, \"adjustment\": 1}; adjustment é um modificador à parte."],
            ["skills", "objeto", "Perícia: grau final. {\"luta\": \"veteran\", \"percepcao\": {\"training\": \"trained\", \"bonus\": 2, \"penalty\": 0, \"attribute\": \"presence\", \"note\": \"...\"}}. Graus: untrained, trained (+5), veteran (+10), expert (+15); aceita treinado e veterano."],
            ["custom_skills", "lista", "Perícias próprias: [{\"name\", \"attribute\" (obrigatório), \"training\", \"bonus\", \"penalty\", \"note\"}]."],
            ["proficiencies", "lista", "[\"armas simples\", \"armas taticas\", \"armas pesadas\", \"protecoes leves\", \"protecoes pesadas\"] ou texto livre."],
            ["test_advantage", "inteiro", "Dados a mais (ou a menos) em todos os testes."],
        ],
        "Perícias: acrobacia, adestramento, artes, atletismo, atualidades, ciencias, crime, diplomacia, enganacao, "
        "fortitude, furtividade, iniciativa, intimidacao, intuicao, investigacao, luta, medicina, ocultismo, percepcao, "
        "pilotagem, pontaria, profissao, reflexos, religiao, sobrevivencia, tatica, tecnologia, vontade.",
    ),
    fields(
        "Recursos e combate",
        [
            ["resources", "objeto", "{\"pv\": 41} ou {\"pv\": {\"max\": 51, \"current\": 41, \"temporary\": 5}}; chaves pv, pe e sanidade. {\"adjustment\": 10} soma ao automático em vez de fixar. Sem class, os três são obrigatórios."],
            ["extra_resources", "lista", "[{\"name\": \"Chaves\", \"max\": 3, \"current\": 2, \"temporary\": 0}]."],
            ["defense", "inteiro ou objeto", "Total final, ou {\"adjustment\": 2} para somar ao automático."],
            ["dodge / block / ritual_dc", "inteiro", "Fixam Esquiva, Bloqueio e DT de rituais. Omita para calcular."],
            ["movement", "inteiro", "Deslocamento em metros."],
            ["resistances", "objeto", "{\"balistico\": 2, \"sangue\": 5}."],
            ["immunities / vulnerabilities / protections", "lista de textos", "Ficam em Proteções, para uso manual."],
            ["conditions", "lista", "[\"Abalado\"] ou [{\"name\", \"active\", \"duration\", \"intensity\", \"source\", \"notes\"}]."],
            ["effects", "lista", "Efeitos automáticos da ficha (veja Efeitos)."],
            ["money", "número", "Dinheiro na carteira."],
        ],
    ),
    fields(
        "Textos e segredos",
        [
            ["personality / objective", "texto", "Até 2.000 cada."],
            ["history / appearance / notes", "texto", "Até 10.000 cada. notes são as Observações da ficha."],
            ["secrets", "texto", "Segredo do mestre (até 20.000). Guardado à parte da ficha: só o mestre da campanha lê."],
            ["images", "qualquer", "Só gera aviso: retrato e token de ficha são enviados no editor."],
        ],
    ),
    fields(
        "Origem como objeto",
        [
            ["official", "texto", "Origem oficial. Com Amnésico, skills é obrigatório: [\"crime\", \"intuicao\"]. paranormal_power: texto com a escolha, quando a origem pede."],
            ["name", "texto", "Origem personalizada (sem official). Campos: description, ability, skills (até 2) e effects."],
            ["effects", "lista", "[{\"kind\": \"skill\", \"target\": \"percepcao\", \"value\": 2, \"context\": \"no escuro\"}]. kind: skill, attribute_test (target é um atributo) ou melee_damage."],
        ],
    ),
    p("Evolução", h2),
    p(
        f"Lista {c('evolution')}: um objeto por marco de NEX, até o NEX da ficha. As escolhas aparecem na aba Evolução, e "
        "a ficha continua evoluindo normalmente depois. Habilidades fixas de classe e trilha entram sozinhas."
    ),
    fields(
        "Campos de cada marco",
        [
            ["nex", "inteiro, obrigatório", "Marco: 5, 10 ... 95, 99."],
            ["trail", "texto", "Só no marco 10. Pode ser omitido se a ficha já tem trail."],
            ["power", "texto", "Poder da própria classe, nos marcos de poder (15, 30, 45, 60, 75, 90)."],
            ["paranormal", "texto", "Poder paranormal, junto com \"power\": \"Transcender\"."],
            ["element", "texto", "Conhecimento, Energia, Morte ou Sangue. Para Especialista em Elemento, Mestre em Elemento e Transcender com Resistir a Elemento."],
            ["power_attribute", "texto", "Agilidade ou Força: Transcender com Sangue Fervente."],
            ["affinity_version", "true/false", "true quando Transcender escolhe a versão de Afinidade."],
            ["skills", "lista", "Duas perícias: poder Treinamento em Perícia."],
            ["ritual / item", "texto", "Ritual da ficha (Ritual Predileto) ou item do inventário, por ref ou nome (Mochila de Utilidades)."],
            ["attribute", "texto", "Atributo aumentado, nos marcos 20, 50, 80 e 95."],
            ["training", "lista", "Perícias que sobem de grau, nos marcos 35 e 70. Quantidade: 2 (combatente), 5 (especialista) ou 3 (ocultista) + Intelecto daquele momento."],
            ["versatility", "objeto", "Só no marco 50: {\"power\": \"...\"} (com os mesmos complementos) ou {\"trail\": \"outra trilha\"}."],
            ["affinity", "texto", "Elemento de Afinidade, no marco 50."],
            ["rituals", "lista", "Ocultista: 3 no marco 5 e 1 em cada marco seguinte. Graduado escolhe 1 a mais em 10, 25, 55 e 85. Círculo: 1º até 20%, 2º de 25 a 50, 3º de 55 a 80, 4º a partir de 85. Ritual de elemento variável: {\"official\": \"...\", \"element\": \"Morte\"}."],
        ],
        "Transcender existe no catálogo do MESA só para combatente e especialista. Ocultista usa os poderes da própria lista.",
    ),
    sample(
        {
            "evolution": [
                {"nex": 10, "trail": "Operações Especiais"},
                {"nex": 15, "power": "Reflexos Defensivos"},
                {"nex": 20, "attribute": "agility"},
                {"nex": 30, "power": "Transcender", "paranormal": "Sangue de Ferro"},
                {"nex": 35, "training": ["luta", "pontaria", "fortitude"]},
                {"nex": 50, "attribute": "vigor", "versatility": {"power": "Golpe Pesado"}, "affinity": "Sangue"},
            ]
        }
    ),
    p("Inventário", h2),
    p(
        f"Cada item de {c('inventory')} pode ser: o <b>nome</b> de um item oficial; um objeto com {c('official')}; um objeto "
        f"com {c('homebrew')} (id ou nome de uma criação); ou um item <b>personalizado</b>, com {c('type')} e os campos da "
        "tabela de criações."
    ),
    fields(
        "Campos de qualquer item",
        [
            ["official / homebrew", "texto", "Qual item. Use só um dos dois."],
            ["ref", "texto", "Apelido único, para citar o item em outro ponto da ficha."],
            ["name / description", "texto", "Trocam nome e descrição sem mudar a mecânica."],
            ["quantity", "inteiro", "Padrão 1. Munição conta em pacotes."],
            ["equipped / in_hand", "true/false", "Equipado soma defesa e efeitos e gera o ataque da arma."],
            ["choices", "objeto", "Escolhas que o item pede (coluna do catálogo): {\"pericia\": \"medicina\"}, {\"attack_form\": \"duas_maos\"}."],
            ["upgrades", "lista", "Modificações e maldições <b>oficiais</b>: [\"Mira Laser\"] ou objeto com a escolha (veja o catálogo). Continuam editáveis em Personalizar equipamento."],
            ["modifications / curses", "lista", "Modificações e maldições <b>homebrew</b>: id da criação ou definição completa."],
            ["bonus_effects", "lista", "Efeitos próprios deste item (veja Efeitos)."],
            ["slots", "número", "Espaços, só em item não oficial."],
            ["charges / max_charges / status / notes", "inteiro / texto", "Cargas, estado e anotações, mostrados no item."],
            ["attack", "objeto", "Só em arma; ajusta o ataque: kind (melee ou ranged), skill, bonus, damage (\"2d10+1d8+5\"), damage_type, range, critical_threshold, critical_multiplier."],
        ],
    ),
    sample(
        {
            "inventory": [
                "Balas longas",
                {"official": "Espada", "equipped": True, "choices": {"attack_form": "duas_maos"},
                 "upgrades": ["Cruel", {"name": "Antielemento", "target_element": "sangue"}]},
                {"official": "Proteção leve", "equipped": True},
                {"type": "weapon", "name": "Carabina", "equipped": True, "damage": "2d8", "damage_type": "balístico",
                 "critical_threshold": 19, "critical_multiplier": 3, "weapon_type": "fogo", "proficiency": "tatica",
                 "range": "Médio", "category": "I", "ammunition_type": "balas_longas", "slots": 2,
                 "upgrades": ["Mira Laser"]},
            ]
        }
    ),
    fields(
        "Ataques avulsos · attacks",
        [
            ["name", "texto, obrigatório", "Use só para ataques que não vêm de uma arma do inventário."],
            ["damage", "dados", "\"1d8\" ou \"1d8+1d6+3\"."],
            ["damage_type / range", "texto", "Tipo de dano e alcance."],
            ["attack_kind", "texto", "melee (Luta) ou ranged (Pontaria)."],
            ["skill", "texto", "Outra perícia para o teste."],
            ["bonus", "inteiro", "Bônus do teste. Cria na ficha uma perícia própria do ataque."],
            ["critical_threshold / critical_multiplier", "inteiro", "2 a 20 (padrão 20) e 2 a 10 (padrão 2)."],
        ],
        "favorite_weapon (na raiz da ficha): ref ou nome da arma favorita, para a trilha Aniquilador.",
    ),
    p("Habilidades", h2),
    p(
        f"{c('abilities')} é só para o que a ficha <b>não</b> recebe sozinha. Aceita o nome de uma habilidade oficial, "
        f"{{\"homebrew\": \"id\"}} ou uma habilidade personalizada, que aparece na aba Habilidades."
    ),
    fields(
        "Habilidade personalizada",
        [
            ["name / description", "texto", "name é obrigatório."],
            ["kind", "texto", "origem, classe, trilha, poder de classe, poder geral, poder paranormal, personalizada ou equipamento."],
            ["source", "texto", "De onde vem (ex.: \"Braço mecânico\")."],
            ["element", "texto", "sangue, morte, conhecimento, energia, medo ou realidade."],
            ["activation / range / duration / uses / prerequisites", "texto", "Ação, alcance, duração, usos e pré-requisitos."],
            ["cost_pe / cost_pv / cost_sanidade", "inteiro", "Custos."],
            ["limitations", "lista de textos", "Limites."],
            ["rolls", "lista", "[{\"label\": \"Cura\", \"dice\": \"2d8+2\"}]. Fica na descrição; para rolar com um clique, use attack."],
            ["attack", "objeto", "Cria um ataque na aba Combate, com os campos dos ataques avulsos."],
            ["effects", "lista", "Efeitos sempre ativos (veja Efeitos)."],
            ["toggle_effects / active", "lista / true", "Efeitos de ligar e desligar; active: true começa ligado."],
            ["notes", "texto", "Anotações."],
        ],
        "Sem effects, toggle_effects ou attack, a habilidade entra como texto para uso manual, e a prévia avisa.",
    ),
    p("Rituais", h2),
    p(
        f"{c('rituals')} traz rituais além dos da evolução: nome oficial, {{\"official\", \"element\"}}, {{\"homebrew\": \"id\"}} ou um "
        "ritual completo com os campos da tabela de criações, mais: affinity, dt, damage_type e prerequisites (texto), "
        "cost_pv, cost_sanidade (inteiro) e instance_notes (anotações)."
    ),
    sample(
        {
            "rituals": [
                "Cicatrização",
                {"official": "Amaldiçoar Arma", "element": "Morte"},
                {"name": "Cinzas do Claustro", "element": "morte", "circle": 1, "cost_pe": 1, "execution": "Padrão",
                 "range": "Curto", "target": "1 ser", "duration": "Instantânea", "resistance": "Fortitude reduz à metade",
                 "rolls": [{"label": "Dano", "dice": "2d8"}],
                 "versions": [{"version": "discente", "extra_pe": 2, "description": "O dano sobe.",
                               "roll": {"label": "Dano", "dice": "4d8"}}]},
            ]
        }
    ),
    p("Criações homebrew", h2),
    p(
        f"Defina em {c('homebrew')}, na raiz, o que várias fichas usam, com um {c('id')} estável, e cite com "
        f"{{\"homebrew\": \"id\"}}. O mestre vê tudo na prévia antes de criar. Definição idêntica a uma da campanha é "
        "reaproveitada; nenhuma criação existente é alterada. Dá também para citar, por nome ou id, o que já está na "
        "biblioteca. Dois nomes iguais geram erro pedindo o id."
    ),
    fields(
        "Campos por tipo (valem também para itens e rituais escritos direto na ficha)",
        [
            ["todos", "", "type, name (obrigatório), description, element, secondary_elements, link (vínculo), notes, effects."],
            ["weapon", "arma", "damage, damage_type, critical_threshold, critical_multiplier, weapon_type (corpo_a_corpo, arremesso, disparo, fogo), proficiency (simples, tatica, pesada), range, category (\"0\" a \"IV\"), ammunition_type; automatic, throwable (true/false), skill."],
            ["equipment", "equipamento", "category, slots, weight, equipment_type (geral, acessorio, municao, protecao), armor_type (light, heavy, shield; só proteção), ammunition_type (só munição), defense_bonus, skill."],
            ["item", "item", "category, uses (inteiro), weight, equipment_type, armor_type, ammunition_type, uses_text."],
            ["ritual", "ritual", "circle (1 a 4), cost_pe, execution, range, target, duration, resistance, rolls, versions: [{version: discente, verdadeiro ou outra; description; extra_pe; roll}]."],
            ["ability / power", "habilidade / poder", "ability_type, activation, cost_pe, cost_pv, cost_sanidade, duration, prerequisites, limitations, toggle_effects."],
            ["modification", "modificação", "applies_to ([\"weapon\", \"equipment\", \"item\"]), restrictions, weapon_effects."],
            ["curse", "maldição", "application, cost_pe, restrictions, weapon_effects."],
        ],
        "ammunition_type: balas_curtas, balas_longas, cartuchos, flechas, combustivel, foguete.",
    ),
    fields(
        "weapon_effects (modificações e maldições)",
        [
            ["attack_bonus / damage_flat", "inteiro", "Bônus no teste e no dano."],
            ["extra_base_dice", "inteiro", "Dados a mais do mesmo tipo da arma."],
            ["extra_damage_dice / extra_damage_type", "dados / texto", "Ex.: \"1d6\" de \"sangue\". extra_damage_on_critical: true multiplica no crítico."],
            ["critical_threat / critical_multiplier", "inteiro", "Aumentam margem e multiplicador."],
            ["range_steps / damage_type / automatic", "inteiro / texto / true", "Alcance, troca de tipo e disparo automático."],
        ],
    ),
    fields(
        "Efeitos · effects, toggle_effects e bonus_effects",
        [
            ["target", "texto, obrigatório", "attribute, skill, defense, attack, damage, movement, resource_max ou resistance."],
            ["key", "texto, obrigatório", "attribute: agility...; skill: luta...; defense e movement: base; attack e damage: melee ou ranged; resource_max: pv, pe, sanidade; resistance: o tipo."],
            ["value", "número, obrigatório", "Valor."],
            ["operation", "texto", "add (padrão), subtract, multiply, replace, minimum, maximum."],
            ["trigger", "texto", "always (padrão), equipped ou active."],
            ["label / duration / duration_amount", "", "Nome; instant, round, turn, scene, session, second, until_removed (padrão)."],
            ["stacking / bonus_type / priority / active", "", "stack (padrão), highest, lowest, replace; texto; inteiro; true/false."],
            ["conditions", "lista", "[{\"target\", \"key\", \"comparison\": eq, ne, gt, gte, lt ou lte, \"value\"}]."],
        ],
    ),
    PageBreak(),
    p('Criatura · "kind": "creature"', h2),
    fields(
        "Campos",
        [
            ["name", "texto, obrigatório", "Nome, até 90 caracteres."],
            ["type", "texto", "Ex.: Criatura paranormal (padrão), Pessoa, Animal, Cultista, Aberração."],
            ["size", "texto", "Minúsculo, Pequeno, Médio (padrão), Grande, Enorme ou Colossal."],
            ["vd", "inteiro", "Valor de desafio (padrão 20)."],
            ["element / secondary_element", "texto", "sangue, morte, conhecimento, energia ou medo. elements_text troca o texto mostrado."],
            ["attributes", "objeto", "{\"agi\": 2, \"for\": 3, \"int\": 0, \"pre\": 1, \"vig\": 3}, de 0 a 100 (padrão 1)."],
            ["hp", "inteiro ou objeto", "Máximo (padrão 20) ou {\"max\": 110, \"current\": 90}."],
            ["defense / movement", "inteiro", "Defesa (padrão 12) e metros (padrão 9)."],
            ["alternative_movement", "lista", "[{\"type\": \"Voo\", \"meters\": 12}]."],
            ["senses / senses_note", "lista / texto", "[\"Faro\", \"Visão no escuro\"] e observação livre."],
            ["resistances", "objeto", "{\"sangue\": 10, \"dano\": 5}. dano = todos os tipos."],
            ["immunities / vulnerabilities", "lista", "Tipos de dano. Texto livre em immunities_note e vulnerabilities_note."],
            ["presence", "objeto", "Presença perturbadora: {\"dt\": 18, \"damage\": \"2d6\", \"nex_immune\": 30}."],
            ["tests", "objeto", "percepcao, iniciativa, fortitude, reflexos, vontade: {\"attribute\": \"pre\", \"bonus\": 5, \"extra_dice\": 0}."],
            ["extra_skills", "lista", "[{\"name\": \"Atletismo\", \"attribute\": \"for\", \"bonus\": 8}]."],
            ["attacks", "lista", "Veja abaixo."],
            ["abilities", "lista", "[{\"name\", \"description\"}]."],
            ["powers", "lista", "[{\"name\", \"element\", \"cost\", \"action\", \"description\", \"damage\", \"damage_type\", \"dt\"}]."],
            ["appearance / behavior / history / secrets", "texto", "secrets só o mestre vê."],
        ],
        "Testes, perícias extras e ataques também aceitam sides (faces do dado), modifier (soma à parte) e, com "
        "\"attribute\": \"nenhum\", dice (quantidade fixa de dados).",
    ),
    fields(
        "Ataque da criatura",
        [
            ["name", "texto, obrigatório", "Nome do ataque."],
            ["kind", "texto", "Corpo a corpo (padrão) ou À distância."],
            ["range", "texto", "Ex.: Corpo a corpo, Curto (9 m), Médio (18 m)."],
            ["attribute / bonus / extra_dice", "", "agi, for, int, pre ou vig; bônus; dados a mais."],
            ["damage / damage_type", "dados / texto", "\"2d6+4\"; corte, impacto, perfuração, balístico, fogo, frio, eletricidade, químico, mental, sangue, morte, conhecimento, energia ou medo."],
            ["element", "texto", "Elemento do ataque."],
            ["critical_threshold / critical_multiplier", "inteiro", "2 a 20 (padrão 20) e 1 a 9 (padrão 2)."],
        ],
    ),
    p("Mensagens da prévia", h2),
    table(
        [
            ["Mensagem", "O que fazer"],
            ["não é um JSON válido", "Vírgula sobrando, aspas simples ou comentários."],
            ["campo desconhecido", "A mensagem lista os campos aceitos naquele ponto."],
            ["não existe. Parecidos: ...", "Use o nome do catálogo, ou crie como personalizado."],
            ["é ambíguo. Use o id: ...", "Dois registros com o mesmo nome: cite o id mostrado."],
            ["deve ser um número (sem aspas)", "Use 2, não \"2\"."],
            ["sem \"class\", informe o máximo", "Ficha sem classe precisa de pv, pe e sanidade."],
            ["faltou informar ...", "Aviso: complete o marco em evolution."],
            ["não concede esta escolha", "Aquele marco de NEX não dá o que foi escrito nele."],
            ["já é concedida pela ficha", "Aviso: a repetição foi descartada."],
            ["já gera ataque pelo inventário", "Aviso: o ataque avulso repetido foi descartado."],
            ["só vale em arma / em item oficial", "Campo no tipo errado de item."],
            ["é diferente do cálculo da ficha", "Aviso: a Defesa informada ficou fixa. Omita defense para calcular."],
        ],
        [0.36 * W, 0.64 * W],
    ),
    *block(
        "O que não entra pelo arquivo",
        "Retrato e token de fichas e criaturas (envie no editor), combates, cenas, pastas e fichas de jogadores. "
        "Não existem no MESA campos próprios para codinome, prestígio, limite de crédito, limite de PE por rodada e "
        "deslocamento especial.",
    ),
    PageBreak(),
    p("Catálogos oficiais", h2),
    p("Use estes nomes. Entre colchetes, o id, que também é aceito."),
]

for row in CATALOG["classes"]:
    story.append(p(row["id"].capitalize(), h3))
    story.append(p("<b>Marcos:</b> " + "; ".join(f"{nex}% {escape(label)}" for nex, label in row["milestones"]) + ".", small))
    story.append(Spacer(1, 3))
    trails = "; ".join(
        f"<b>{escape(trail['track'])}</b> ({', '.join(f'{nex}% {escape(name)}' for nex, name in trail['abilities'])})"
        for trail in row["trails"]
    )
    story.append(p(f"<b>Trilhas:</b> {trails}.", small))
    story.append(Spacer(1, 3))
    powers = "; ".join(escape(name) + (f" ({escape(needs)})" if needs else "") for name, needs in row["powers"])
    story.append(p(f"<b>Poderes (pré-requisito):</b> {powers}.", small))
story += block("Poderes paranormais (elemento)", "; ".join(f"{escape(n)} ({escape(e)})" for n, e in CATALOG["paranormal"]) + ".")
story += block(
    "Origens (perícias · poder)",
    "; ".join(
        f"<b>{escape(name)}</b> ({escape(skills) or 'à escolha'} · {escape(power)})" for name, skills, power in CATALOG["origins"]
    )
    + ".",
)

story.append(p("Itens", h3))
groups = {}
for item in CATALOG["items"]:
    label = f"{escape(item['name'])} [{item['id']}]"
    if item["choices"]:
        label += f" — escolha: {escape(', '.join(item['choices']))}"
    groups.setdefault(item["group"], []).append(label)
for group in sorted(groups):
    story += [p(f"<b>{escape(group)}:</b> " + "; ".join(groups[group]) + ".", small), Spacer(1, 3)]

TARGETS = {"weapon": "arma", "ammunition": "munição", "armor": "proteção", "accessory": "acessório"}
KINDS = {"modification": "Modificações", "curse": "Maldições"}
PARAMETERS = {
    "skill": "skill: perícia",
    "targetElement": "target_element: conhecimento, energia, morte ou sangue",
    "element": "element: conhecimento, energia, morte, sangue ou medo",
    "ritual": "ritual: nome oficial",
}
story.append(p("Melhorias oficiais (campo upgrades)", h3))
groups = {}
for entry in CATALOG["upgrades"]:
    label = escape(entry["name"])
    if entry["parameters"]:
        label += f" ({'; '.join(PARAMETERS[name] for name in entry['parameters'])})"
    groups.setdefault(f"{KINDS[entry['kind']]} de {TARGETS[entry['target']]}", []).append(label)
for group, values in groups.items():
    story += [p(f"<b>{group}:</b> " + ", ".join(values) + ".", small), Spacer(1, 3)]

story.append(p("Rituais", h3))
for circle in (1, 2, 3, 4):
    values = [
        f"{escape(row['name'])} ({escape(row['element'])}{': ' + escape(', '.join(row['elements'])) if row['elements'] else ''})"
        for row in CATALOG["rituals"]
        if row["circle"] == circle
    ]
    story += [p(f"<b>{circle}º círculo:</b> " + "; ".join(values) + ".", small), Spacer(1, 3)]

story += [
    PageBreak(),
    p("Exemplo completo", h2),
    p(
        "É o mesmo arquivo do botão <b>Exemplo .json</b>: as quatro classes, uma ficha sem classe, um NPC sem ficha, uma "
        "criatura e criações homebrew. Ele importa sem erros."
    ),
    p("homebrew", h3),
]
for entry in example["homebrew"]:
    story.append(sample(entry))
story.append(p("entries", h3))
for entry in example["entries"]:
    # Blocos longos quebram de página por trechos, sem cortar linhas.
    lines = [part for line in compact(entry).split("\n") for part in wrap_line(line)]
    for start in range(0, len(lines), 60):
        story.append(pre("\n".join(lines[start : start + 60])))


def page(canvas, doc):
    canvas.saveState()
    canvas.setFont(SANS, 7.5)
    canvas.setFillColor(SOFT)
    canvas.drawString(18 * mm, 10 * mm, "MESA · formato mesa-campanha v2")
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
    subject="Formato mesa-campanha versão 2",
)
doc.build(story, onFirstPage=page, onLaterPages=page)
print(f"Gerado: {OUTPUT.relative_to(ROOT)}")

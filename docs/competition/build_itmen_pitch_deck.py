from __future__ import annotations

from pathlib import Path
from typing import Iterable

import pymupdf
import qrcode
from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_AUTO_SHAPE_TYPE, MSO_CONNECTOR
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt


ROOT = Path(__file__).resolve().parents[2]
COMP = ROOT / "docs" / "competition"
ASSET_DIR = COMP / "pitch-deck-assets"
OUT = COMP / "Itmen-Create-AI-Agents-Pitch-Deck-2026.pptx"
PDF_TEMPLATE = COMP / "AI AGENTS  PITCH DECK TEMPLATE 2026-6.pdf"
DOCTOR_SCREEN = COMP / "doctor-view-example.jpg"
APP_ICON = ROOT / "public" / "app-icon.jpg"


# Template palette sampled from the official PDF.
NAVY = "1D1A6E"
PURPLE = "6A4BB5"
DEEP_PURPLE = "3B2A8C"
VIOLET = "7D2BB0"
INK = "2E3550"
MUTED = "6B6D83"
LAVENDER = "F3EEFB"
LAVENDER_2 = "EEE7F7"
CORAL = "F29A9A"
CORAL_SOFT = "FBE9EE"
PEACH = "FDF0ED"
GREEN = "3D8B78"
GREEN_SOFT = "E8F4F0"
YELLOW = "F4C95D"
YELLOW_SOFT = "FFF7DC"
RED = "C9475C"
RED_SOFT = "FBE8EC"
SKY = "DDECF3"
WHITE = "FFFFFF"
LINE = "D9D4E8"

SLIDE_W = Inches(13.333)
SLIDE_H = Inches(7.5)


def rgb(value: str) -> RGBColor:
    value = value.lstrip("#")
    return RGBColor(int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


def ensure_assets() -> None:
    ASSET_DIR.mkdir(parents=True, exist_ok=True)

    # Reuse the exact wave and competition mark from the official template.
    doc = pymupdf.open(PDF_TEMPLATE)
    page = doc[14]  # Slide 1 guidance page contains clean theme assets.
    matrix = pymupdf.Matrix(3, 3)
    page_rect = page.rect

    wave_clip = pymupdf.Rect(page_rect.width * 0.78, 0, page_rect.width, page_rect.height * 0.19)
    page.get_pixmap(matrix=matrix, clip=wave_clip, alpha=False).save(ASSET_DIR / "template-wave.png")

    logo_clip = pymupdf.Rect(0, page_rect.height * 0.87, page_rect.width * 0.19, page_rect.height)
    page.get_pixmap(matrix=matrix, clip=logo_clip, alpha=False).save(ASSET_DIR / "competition-mark.png")
    doc.close()

    qr = qrcode.QRCode(version=4, box_size=14, border=2)
    qr.add_data("https://etamman.com/")
    qr.make(fit=True)
    qr.make_image(fill_color="#1D1A6E", back_color="white").save(ASSET_DIR / "etamman-qr.png")


def set_fill(shape, color: str, transparency: int = 0) -> None:
    shape.fill.solid()
    shape.fill.fore_color.rgb = rgb(color)
    shape.fill.transparency = transparency


def set_line(shape, color: str | None = None, width: float = 1.0, transparency: int = 0) -> None:
    if color is None:
        shape.line.fill.background()
        return
    shape.line.color.rgb = rgb(color)
    shape.line.width = Pt(width)
    shape.line.transparency = transparency


def add_text(
    slide,
    text: str,
    x: float,
    y: float,
    w: float,
    h: float,
    *,
    size: float = 14,
    color: str = INK,
    bold: bool = False,
    font: str = "Arial",
    align=PP_ALIGN.LEFT,
    valign=MSO_ANCHOR.TOP,
    margin: float = 0.04,
    italic: bool = False,
    line_spacing: float = 1.0,
):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.clear()
    tf.margin_left = Inches(margin)
    tf.margin_right = Inches(margin)
    tf.margin_top = Inches(margin)
    tf.margin_bottom = Inches(margin)
    tf.vertical_anchor = valign
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = line_spacing
    run = p.add_run()
    run.text = text
    run.font.name = font
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = rgb(color)
    return box


def add_rich_lines(
    slide,
    lines: Iterable[tuple[str, str]],
    x: float,
    y: float,
    w: float,
    h: float,
    *,
    size: float = 13,
    bullet: bool = True,
    spacing: float = 6,
    color: str = INK,
):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.clear()
    tf.margin_left = Inches(0.10)
    tf.margin_right = Inches(0.05)
    tf.margin_top = Inches(0.05)
    tf.margin_bottom = Inches(0.03)
    tf.word_wrap = True
    for i, (lead, rest) in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.space_after = Pt(spacing)
        p.line_spacing = 1.02
        if bullet:
            p.text = "• "
        r1 = p.add_run()
        r1.text = lead
        r1.font.name = "Arial"
        r1.font.size = Pt(size)
        r1.font.bold = bool(lead)
        r1.font.color.rgb = rgb(color)
        r2 = p.add_run()
        r2.text = rest
        r2.font.name = "Arial"
        r2.font.size = Pt(size)
        r2.font.color.rgb = rgb(color)
    return box


def add_box(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    *,
    fill: str = LAVENDER,
    line: str | None = None,
    radius=True,
):
    shape_type = MSO_AUTO_SHAPE_TYPE.ROUNDED_RECTANGLE if radius else MSO_AUTO_SHAPE_TYPE.RECTANGLE
    shape = slide.shapes.add_shape(shape_type, Inches(x), Inches(y), Inches(w), Inches(h))
    set_fill(shape, fill)
    set_line(shape, line)
    return shape


def add_pill(slide, text: str, x: float, y: float, w: float, color: str = PURPLE, text_color: str = WHITE):
    shape = add_box(slide, x, y, w, 0.34, fill=color, line=None)
    add_text(slide, text, x, y + 0.005, w, 0.32, size=10, color=text_color, bold=True,
             align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)
    return shape


def add_circle_label(slide, label: str, x: float, y: float, d: float, fill: str, text_color=WHITE, size=13):
    shape = slide.shapes.add_shape(MSO_AUTO_SHAPE_TYPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d))
    set_fill(shape, fill)
    set_line(shape, None)
    add_text(slide, label, x, y, d, d, size=size, color=text_color, bold=True,
             align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)
    return shape


def add_picture_contain(slide, path: Path, x: float, y: float, w: float, h: float):
    with Image.open(path) as im:
        iw, ih = im.size
    ratio = min(w / iw, h / ih)
    pw, ph = iw * ratio, ih * ratio
    return slide.shapes.add_picture(str(path), Inches(x + (w - pw) / 2), Inches(y + (h - ph) / 2),
                                    width=Inches(pw), height=Inches(ph))


def add_picture_crop(slide, path: Path, x: float, y: float, w: float, h: float):
    pic = slide.shapes.add_picture(str(path), Inches(x), Inches(y), width=Inches(w), height=Inches(h))
    with Image.open(path) as im:
        iw, ih = im.size
    src = iw / ih
    target = w / h
    if src > target:
        visible = target / src
        crop = (1 - visible) / 2
        pic.crop_left = crop
        pic.crop_right = crop
    elif src < target:
        visible = src / target
        crop = (1 - visible) / 2
        pic.crop_top = crop
        pic.crop_bottom = crop
    return pic


def base_slide(prs: Presentation, title: str, subtitle: str = "", number: str = ""):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg = slide.background.fill
    bg.solid()
    bg.fore_color.rgb = rgb(WHITE)

    add_picture_contain(slide, ASSET_DIR / "template-wave.png", 10.52, 0.0, 2.81, 1.2)
    add_text(slide, title.upper(), 0.62, 0.48, 10.5, 0.46, size=22, color=NAVY, bold=True,
             valign=MSO_ANCHOR.MIDDLE, margin=0)
    if subtitle:
        add_text(slide, subtitle, 0.64, 0.96, 10.3, 0.32, size=10.5, color=PURPLE, italic=True, margin=0)

    add_picture_contain(slide, ASSET_DIR / "competition-mark.png", 0.05, 6.92, 1.78, 0.52)
    add_text(slide, f"ITMEN  •  CREATE AI AGENTS CHAMPIONSHIP 2026{('  •  '+number) if number else ''}",
             8.22, 7.14, 4.58, 0.18, size=7.6, color=MUTED, align=PP_ALIGN.RIGHT, margin=0)
    return slide


def add_heading_band(slide, text: str, x: float, y: float, w: float, color: str = PURPLE):
    add_pill(slide, text, x, y, w, color=color)


def add_metric(slide, value: str, label: str, x: float, y: float, w: float, *, fill=LAVENDER, value_color=NAVY):
    add_box(slide, x, y, w, 1.05, fill=fill)
    add_text(slide, value, x + 0.12, y + 0.12, w - 0.24, 0.42, size=22, color=value_color, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, label, x + 0.12, y + 0.61, w - 0.24, 0.28, size=9.2, color=INK,
             align=PP_ALIGN.CENTER, margin=0)


def connector(slide, x1: float, y1: float, x2: float, y2: float, color=PURPLE, width=2.0):
    line = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    set_line(line, color, width)
    line.line.end_arrowhead = True
    return line


def slide_cover(prs: Presentation):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = rgb(WHITE)
    add_picture_contain(slide, ASSET_DIR / "template-wave.png", 8.8, 0.0, 4.53, 1.92)
    add_picture_contain(slide, ASSET_DIR / "competition-mark.png", 0.36, 6.66, 2.25, 0.64)

    add_box(slide, 0.68, 0.82, 0.12, 4.72, fill=CORAL, line=None, radius=False)
    add_picture_contain(slide, APP_ICON, 0.98, 0.89, 1.12, 1.12)
    add_text(slide, "ITMEN", 0.98, 2.10, 8.2, 0.76, size=42, color=NAVY, bold=True, margin=0)
    add_text(slide, "The AI care-circle agent that watches the gap\nbetween mental-health visits.",
             1.02, 2.95, 8.7, 1.24, size=24, color=DEEP_PURPLE, bold=True, margin=0)
    add_text(slide, "Continuous follow-up  •  consented escalation  •  clinician in control",
             1.02, 4.39, 8.6, 0.34, size=12.5, color=MUTED, margin=0)
    add_pill(slide, "WORKING AI AGENT PROTOTYPE", 1.02, 5.05, 2.85, color=PURPLE)
    add_text(slide, "Create AI Agents Championship 2026", 1.02, 5.56, 5.8, 0.34,
             size=13, color=INK, bold=True, margin=0)
    add_text(slide, "[Founder Name]  •  [Clinical Lead Name]", 1.02, 5.96, 6.3, 0.3,
             size=11, color=MUTED, margin=0)

    add_box(slide, 9.35, 2.0, 3.22, 3.65, fill=LAVENDER, line=LINE)
    add_picture_contain(slide, ASSET_DIR / "etamman-qr.png", 9.78, 2.30, 2.35, 2.35)
    add_text(slide, "TRY THE PROTOTYPE", 9.62, 4.83, 2.68, 0.3, size=10, color=NAVY, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    link = add_text(slide, "etamman.com", 9.62, 5.15, 2.68, 0.32, size=13, color=PURPLE, bold=True,
                    align=PP_ALIGN.CENTER, margin=0)
    link.text_frame.paragraphs[0].runs[0].hyperlink.address = "https://etamman.com/"


def slide_business(prs: Presentation):
    slide = base_slide(prs, "Slide 1: Business Concept & AI Agent Solution",
                       "Continuous mental-health follow-up, with the clinician still in control", "01")

    add_heading_band(slide, "THE BUSINESS", 0.67, 1.42, 1.70, color=PURPLE)
    add_rich_lines(slide, [
        ("Mobile-first follow-up", " for patients already receiving psychiatric care."),
        ("One care circle", " connects the patient, psychiatrist and up to three consented trusted relatives."),
        ("Patient subscription", " with clinician-led distribution; critical safety features stay free."),
    ], 0.67, 1.88, 5.02, 2.13, size=13.2, spacing=9)

    add_heading_band(slide, "THE AGENT", 0.67, 4.22, 1.70, color=CORAL)
    add_rich_lines(slide, [
        ("Monitors", " adaptive check-ins, chat signals, medication adherence and relative reports."),
        ("Decides", " the highest safe risk level using deterministic rules plus de-identified AI."),
        ("Acts", " through safety screens, consented alerts and dated pre-visit summaries."),
    ], 0.67, 4.67, 5.22, 1.72, size=12.8, spacing=6)

    add_box(slide, 6.2, 1.45, 6.2, 4.95, fill=PEACH, line=None)
    add_picture_crop(slide, DOCTOR_SCREEN, 6.49, 1.77, 5.62, 3.48)
    add_pill(slide, "REAL PROTOTYPE • SYNTHETIC DATA", 8.04, 5.47, 2.65, color=NAVY)
    add_text(slide, "A clinician sees 30-day mood and sleep trends, medication adherence,\nrelative observations and risk alerts in one record.",
             6.69, 5.92, 5.2, 0.5, size=10.4, color=INK, align=PP_ALIGN.CENTER, margin=0)


def slide_problem(prs: Presentation):
    slide = base_slide(prs, "Slide 2: The Problem and Solution",
                       "The highest-risk days happen between appointments", "02")
    add_heading_band(slide, "TODAY", 0.72, 1.43, 1.3, color=CORAL)
    add_box(slide, 0.67, 1.83, 5.72, 4.67, fill=CORAL_SOFT)
    add_rich_lines(slide, [
        ("Weeks of silence", " between short, separated appointments."),
        ("Memory bias", " turns the previous month into an incomplete story."),
        ("Family insight", " arrives informally by phone — or never reaches the clinician."),
        ("WhatsApp and calls", " create no structured record, protocol or escalation loop."),
    ], 0.98, 2.19, 5.05, 2.61, size=14.2, spacing=12)
    add_text(slide, "The clinician sees a snapshot.\nDeterioration can happen in the gap.", 1.04, 5.25, 4.96, 0.78,
             size=17, color=RED, bold=True, align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)

    add_heading_band(slide, "WITH ITMEN", 6.92, 1.43, 1.75, color=PURPLE)
    add_box(slide, 6.87, 1.83, 5.72, 4.67, fill=LAVENDER)
    add_rich_lines(slide, [
        ("≤5 adaptive questions", " capture mood, sleep, protocol signals and medication adherence."),
        ("Rule-first escalation", " adds AI assessment without allowing AI to lower a rule-based alert."),
        ("Consented care circle", " delivers the right alert to the right person."),
        ("Dated clinical summary", " helps the psychiatrist start the visit from evidence, not recall."),
    ], 7.17, 2.19, 5.05, 2.61, size=14.0, spacing=12)
    add_text(slide, "Continuous signals → early action → clinician decision", 7.17, 5.39, 5.05, 0.54,
             size=16.5, color=NAVY, bold=True, align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE)
    connector(slide, 6.46, 4.18, 6.80, 4.18, color=PURPLE, width=3)


def slide_market(prs: Presentation):
    slide = base_slide(prs, "Slide 3: Target Customers, Persona & Market Opportunity",
                       "Start with patients already seeing a psychiatrist", "03")

    add_box(slide, 0.67, 1.42, 4.0, 4.98, fill=LAVENDER)
    add_heading_band(slide, "IDEAL FIRST CUSTOMER", 0.92, 1.73, 2.33, color=PURPLE)
    add_circle_label(slide, "P", 0.98, 2.28, 0.72, fill=NAVY, size=22)
    add_text(slide, "Adult outpatient under psychiatric care", 1.87, 2.26, 2.40, 0.49,
             size=15, color=NAVY, bold=True, margin=0)
    add_rich_lines(slide, [
        ("Uses", " a smartphone and attends follow-up every 4–8 weeks."),
        ("Needs", " a lightweight daily routine and a clear safety path."),
        ("Clinical user", " psychiatrist or licensed clinic."),
        ("Payer", " patient, in the latest business model."),
    ], 0.95, 3.02, 3.37, 2.45, size=12.2, spacing=8)
    add_text(slide, "Clinician invites patient → patient adds trusted relatives", 1.00, 5.72, 3.31, 0.40,
             size=11.2, color=PURPLE, bold=True, align=PP_ALIGN.CENTER, margin=0)

    add_heading_band(slide, "SERVICEABLE MARKET ESTIMATE", 4.96, 1.42, 2.56, color=CORAL)
    countries = [
        ("EGYPT", "~360k", "$30M / year", CORAL_SOFT),
        ("UAE", "~114k", "$14M / year", LAVENDER),
        ("SAUDI ARABIA", "~340k", "$42M / year", PEACH),
    ]
    x = 4.96
    for name, people, value, fill in countries:
        add_box(slide, x, 1.92, 2.37, 2.00, fill=fill, line=LINE)
        add_text(slide, name, x + 0.15, 2.13, 2.07, 0.28, size=10.6, color=MUTED, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        add_text(slide, people, x + 0.15, 2.52, 2.07, 0.42, size=23, color=NAVY, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        add_text(slide, "serviceable patients", x + 0.15, 2.97, 2.07, 0.25, size=8.8, color=MUTED,
                 align=PP_ALIGN.CENTER, margin=0)
        add_text(slide, value, x + 0.15, 3.42, 2.07, 0.27, size=12, color=PURPLE, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        x += 2.57

    add_box(slide, 4.96, 4.24, 7.52, 1.35, fill=NAVY)
    add_text(slide, "≈ $87M", 5.20, 4.49, 2.27, 0.46, size=27, color=WHITE, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, "annual serviceable market across the three launch countries", 7.45, 4.49, 4.50, 0.46,
             size=14, color=WHITE, bold=True, valign=MSO_ANCHOR.MIDDLE, margin=0)
    add_text(slide, "2029 base-case revenue forecast: $1.90M ≈ 2% of the current plan’s serviceable market",
             5.24, 5.83, 6.97, 0.40, size=12.2, color=DEEP_PURPLE, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, "Sources: current competition plan; WHO/Zawya, MOHAP 2022, Oliver Wyman 2026. All market sizes are planning estimates and require final source verification.",
             0.75, 6.56, 11.85, 0.22, size=7.5, color=MUTED, align=PP_ALIGN.CENTER, margin=0)


def slide_demo(prs: Presentation):
    slide = base_slide(prs, "Slide 4: How the AI Agent Works — Prototype Demo",
                       "From a two-minute check-in to a clinician-reviewed action", "04")

    labels = [
        ("1", "TRIGGER", "Daily check-in\nchat or relative report", PURPLE),
        ("2", "DECIDE", "Rules + de-identified AI\nhighest risk wins", CORAL),
        ("3", "ACT", "Safety screen +\nconsented alerts", NAVY),
        ("4", "OVERSIGHT", "Clinician reviews,\ncontacts and acknowledges", GREEN),
        ("5", "RESULT", "Dated pre-visit\nsummary", VIOLET),
    ]
    x = 0.64
    for i, (num, title, body, color) in enumerate(labels):
        add_box(slide, x, 1.42, 2.17, 1.34, fill=LAVENDER if i % 2 == 0 else PEACH, line=LINE)
        add_circle_label(slide, num, x + 0.10, 1.53, 0.46, fill=color, size=12)
        add_text(slide, title, x + 0.66, 1.56, 1.36, 0.22, size=9.8, color=color, bold=True, margin=0)
        add_text(slide, body, x + 0.17, 1.95, 1.82, 0.57, size=10.4, color=INK,
                 align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)
        if i < len(labels) - 1:
            connector(slide, x + 2.19, 2.08, x + 2.40, 2.08, color=PURPLE, width=2)
        x += 2.53

    add_box(slide, 0.67, 3.05, 8.35, 3.15, fill="F7F5FB", line=PURPLE)
    add_text(slide, "2-MINUTE DEMO VIDEO", 1.05, 3.46, 7.58, 0.44, size=24, color=NAVY, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, "Insert the final MP4 here\nSynthetic patient check-in → red alert → clinician acknowledgement → pre-visit summary",
             1.24, 4.10, 7.20, 0.84, size=15, color=PURPLE, bold=True,
             align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)
    add_pill(slide, "SYNTHETIC DEMO DATA • NO REAL PATIENT INFORMATION", 2.41, 5.34, 4.87, color=RED)

    add_box(slide, 9.35, 3.05, 3.24, 3.15, fill=PEACH)
    add_heading_band(slide, "HUMAN CONTROL & LIMITS", 9.68, 3.38, 2.55, color=CORAL)
    add_rich_lines(slide, [
        ("Clinician", " decides every clinical action."),
        ("Never", " diagnoses or changes medication."),
        ("Failure", " preserves the user input and offers retry."),
        ("Safety", " help remains available without payment."),
    ], 9.63, 3.91, 2.70, 1.84, size=10.7, spacing=5)


def slide_architecture(prs: Presentation):
    slide = base_slide(prs, "Slide 5: Technical Architecture & Safety",
                       "Rule-first safety, privacy by role, humans in control", "05")

    nodes = [
        (0.72, 1.70, 2.18, 1.04, "PATIENT INPUT", "Check-in • chat • meds", LAVENDER, PURPLE),
        (3.20, 1.70, 2.20, 1.04, "SERVER API", "Express + repository layer", PEACH, CORAL),
        (5.72, 1.70, 2.30, 1.04, "RISK DECISION", "Rules + AI • max wins", RED_SOFT, RED),
        (8.34, 1.70, 2.15, 1.04, "TOOLS", "Alerts • safety • summary", LAVENDER, NAVY),
        (10.82, 1.70, 1.82, 1.04, "HUMAN", "Clinician decides", GREEN_SOFT, GREEN),
    ]
    for i, (x, y, w, h, head, body, fill, accent) in enumerate(nodes):
        add_box(slide, x, y, w, h, fill=fill, line=accent)
        add_text(slide, head, x + 0.12, y + 0.16, w - 0.24, 0.24, size=10, color=accent, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        add_text(slide, body, x + 0.10, y + 0.52, w - 0.20, 0.29, size=9.4, color=INK,
                 align=PP_ALIGN.CENTER, margin=0)
        if i < len(nodes) - 1:
            connector(slide, x + w + 0.05, y + 0.52, nodes[i + 1][0] - 0.05, y + 0.52, color=PURPLE)

    add_heading_band(slide, "DATA & PRIVACY", 0.72, 3.18, 1.88, color=PURPLE)
    add_box(slide, 0.67, 3.60, 3.90, 2.45, fill=LAVENDER)
    add_rich_lines(slide, [
        ("De-identification", " removes names, email and phone before AI calls."),
        ("Consent gate", " controls doctor and relative notifications."),
        ("Role blindness", " relatives and admins cannot read clinical records."),
        ("Deletion", " account data can be removed on request."),
    ], 0.91, 3.88, 3.44, 1.78, size=11.2, spacing=6)

    add_heading_band(slide, "SAFETY INVARIANTS", 4.78, 3.18, 2.02, color=CORAL)
    add_box(slide, 4.73, 3.60, 3.90, 2.45, fill=CORAL_SOFT)
    add_rich_lines(slide, [
        ("Final risk", " = max(deterministic rules, AI assessment)."),
        ("Server-owned", " scores and alert state cannot be forged by the client."),
        ("Red alerts", " re-send until acknowledgement or retry limit."),
        ("Emergency help", " is never behind a paywall."),
    ], 4.97, 3.88, 3.44, 1.78, size=11.2, spacing=6)

    add_heading_band(slide, "ACTUAL STACK", 8.84, 3.18, 1.60, color=NAVY)
    add_box(slide, 8.79, 3.60, 3.86, 2.45, fill=PEACH)
    add_rich_lines(slide, [
        ("Frontend", " React 19 + TypeScript + Vite PWA."),
        ("Backend", " Express + Firebase Auth/Firestore."),
        ("AI", " Gemini behind a server-side provider abstraction."),
        ("Operations", " notification dispatcher, audit trail and admin portal."),
    ], 9.03, 3.88, 3.38, 1.78, size=11.2, spacing=6)


def slide_metrics(prs: Presentation):
    slide = base_slide(prs, "Slide 6: Performance Metrics & Efficiency",
                       "Measured evidence today — pilot outcomes next", "06")
    add_metric(slide, "67 / 67", "automated tests passed", 0.67, 1.43, 2.76, fill=LAVENDER)
    add_metric(slide, "22", "test suites", 3.62, 1.43, 2.42, fill=CORAL_SOFT)
    add_metric(slide, "PASS", "production build", 6.23, 1.43, 2.42, fill=GREEN_SOFT, value_color=GREEN)
    add_metric(slide, "$0.03–0.04", "estimated technology cost / monitored patient-day", 8.84, 1.43, 3.79,
               fill=YELLOW_SOFT, value_color=DEEP_PURPLE)

    add_heading_band(slide, "TESTED SAFETY & RELIABILITY", 0.72, 2.92, 2.58, color=PURPLE)
    add_box(slide, 0.67, 3.35, 5.82, 2.63, fill=LAVENDER)
    add_rich_lines(slide, [
        ("Risk invariant", " AI can never lower deterministic risk."),
        ("Language coverage", " Arabic and English red-flag phrases."),
        ("Consent-aware dispatch", " correct recipients only, without duplication."),
        ("Escalation control", " retry unacknowledged red alerts; stop after acknowledgement."),
        ("Failure handling", " transient AI failures retry once and preserve the user message."),
    ], 0.95, 3.64, 5.27, 1.97, size=11.5, spacing=6)

    add_heading_band(slide, "PILOT MEASURES", 6.79, 2.92, 1.75, color=CORAL)
    add_box(slide, 6.74, 3.35, 5.89, 2.63, fill=CORAL_SOFT)
    add_rich_lines(slide, [
        ("Clinician time", " saved preparing for each visit."),
        ("Acknowledgement", " share of urgent alerts acknowledged within 15 minutes."),
        ("Engagement", " patients completing at least four check-ins weekly."),
        ("Clinical review", " false positives, false negatives and reasons."),
        ("Unit economics", " actual model, cloud and messaging cost per completed workflow."),
    ], 7.02, 3.64, 5.33, 1.97, size=11.5, spacing=6)
    add_text(slide, "Measured: test and build results.  Estimated: technology cost from the current financial plan.  Targets: not yet clinical outcomes.",
             0.76, 6.36, 11.86, 0.25, size=8.5, color=MUTED, align=PP_ALIGN.CENTER, margin=0)


def slide_validation(prs: Presentation):
    slide = base_slide(prs, "Slide 7: User Validation",
                       "Prototype evidence is strong; real-user validation is the next gap", "07")

    add_heading_band(slide, "VALIDATED IN THE PRODUCT", 0.72, 1.43, 2.52, color=PURPLE)
    add_box(slide, 0.67, 1.85, 5.85, 4.51, fill=LAVENDER)
    add_rich_lines(slide, [
        ("End-to-end workflow", " exists across patient, psychiatrist, relative and admin roles."),
        ("Synthetic clinical coverage", " includes five personas spanning risk levels 0–3."),
        ("Consent and privacy", " are enforced in application logic and database rules."),
        ("Safety behavior", " is covered by automated rule, alert and retry tests."),
    ], 0.98, 2.20, 5.19, 2.45, size=13.0, spacing=11)
    add_text(slide, "What this proves", 1.01, 5.05, 2.05, 0.28, size=11, color=PURPLE, bold=True, margin=0)
    add_text(slide, "The prototype can execute the workflow reliably with synthetic data.",
             1.01, 5.43, 5.03, 0.54, size=15.5, color=NAVY, bold=True, margin=0)

    add_heading_band(slide, "VALIDATE BEFORE PILOT", 6.82, 1.43, 2.28, color=CORAL)
    add_box(slide, 6.77, 1.85, 5.85, 4.51, fill=CORAL_SOFT)
    add_rich_lines(slide, [
        ("5–10 psychiatrist interviews", " on workflow, willingness to adopt and price."),
        ("Supervised usability sessions", " with documented completion time and confusion points."),
        ("Pilot letters of interest", " from licensed clinics in Egypt and the UAE."),
        ("Clinical outcome protocol", " for alert quality, adherence and visit preparation time."),
    ], 7.07, 2.20, 5.20, 2.45, size=13.0, spacing=11)
    add_text(slide, "What this will prove", 7.10, 5.05, 2.05, 0.28, size=11, color=CORAL, bold=True, margin=0)
    add_text(slide, "Demand, usability, clinical fit and willingness to pay — without overstating evidence.",
             7.10, 5.43, 5.00, 0.54, size=15, color=RED, bold=True, margin=0)


def slide_competition(prs: Presentation):
    slide = base_slide(prs, "Slide 8: Unique Value & Competitive Landscape",
                       "Not another therapy marketplace — the follow-up layer after the visit", "08")

    cols = [
        ("ALTERNATIVE", 0.70, 2.56),
        ("TREATS / MATCHES", 3.26, 1.42),
        ("DAILY FOLLOW-UP", 4.68, 1.46),
        ("CARE CIRCLE", 6.14, 1.34),
        ("RULE-FIRST SAFETY", 7.48, 1.68),
        ("CLINICIAN ACK", 9.16, 1.43),
        ("DATED SUMMARY", 10.59, 1.80),
    ]
    y0 = 1.62
    for title, x, w in cols:
        add_box(slide, x, y0, w, 0.73, fill=NAVY, line=None)
        add_text(slide, title, x + 0.06, y0 + 0.08, w - 0.12, 0.55, size=8.3, color=WHITE, bold=True,
                 align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)

    rows = [
        ("Therapy marketplaces\nShezlong • Labayh • Takalam", ["●", "○", "○", "△", "○", "○"]),
        ("WhatsApp / phone calls", ["○", "△", "△", "○", "○", "○"]),
        ("Clinic records", ["○", "○", "○", "○", "○", "△"]),
        ("ITMEN", ["●", "●", "●", "●", "●", "●"]),
    ]
    y = 2.48
    for r_idx, (name, marks) in enumerate(rows):
        fill = LAVENDER if r_idx % 2 == 0 else PEACH
        if name == "ITMEN":
            fill = GREEN_SOFT
        add_box(slide, 0.70, y, 2.56, 0.88, fill=fill, line=LINE, radius=False)
        add_text(slide, name, 0.84, y + 0.13, 2.28, 0.59, size=10.7 if name != "ITMEN" else 14,
                 color=NAVY, bold=name == "ITMEN", valign=MSO_ANCHOR.MIDDLE, margin=0)
        for c_idx, mark in enumerate(marks):
            x, w = cols[c_idx + 1][1], cols[c_idx + 1][2]
            add_box(slide, x, y, w, 0.88, fill=fill, line=LINE, radius=False)
            mark_color = GREEN if mark == "●" else (CORAL if mark == "△" else MUTED)
            add_text(slide, mark, x, y + 0.09, w, 0.65, size=21, color=mark_color, bold=True,
                     align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)
        y += 0.92

    add_pill(slide, "WHY IT IS HARDER TO REPLACE", 0.75, 6.25, 2.66, color=PURPLE)
    add_text(slide, "Longitudinal patient history  •  multi-person care circle  •  clinically governed safety workflow  •  outcome data over time",
             3.58, 6.25, 8.49, 0.35, size=11.7, color=NAVY, bold=True, valign=MSO_ANCHOR.MIDDLE, margin=0)
    add_text(slide, "Legend: ● core capability   △ partial / informal   ○ not core. Competitive claims require final source verification before submission.",
             0.78, 6.69, 11.80, 0.20, size=7.5, color=MUTED, align=PP_ALIGN.CENTER, margin=0)


def slide_revenue(prs: Presentation):
    slide = base_slide(prs, "Slide 9: Revenue Model & Profitability",
                       "Low-cost subscription, clinician-led acquisition", "09")

    add_heading_band(slide, "WHO PAYS", 0.72, 1.42, 1.35, color=PURPLE)
    add_box(slide, 0.67, 1.84, 4.08, 4.55, fill=LAVENDER)
    add_text(slide, "PATIENT SUBSCRIPTION", 1.03, 2.16, 3.36, 0.32, size=14, color=NAVY, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    prices = [("EGYPT", "EGP 350"), ("UAE", "AED 39"), ("SAUDI", "SAR 39")]
    y = 2.70
    for market, price in prices:
        add_box(slide, 1.02, y, 3.40, 0.71, fill=WHITE, line=LINE)
        add_text(slide, market, 1.20, y + 0.17, 1.35, 0.24, size=10.5, color=MUTED, bold=True, margin=0)
        add_text(slide, price + " / month", 2.39, y + 0.16, 1.79, 0.26, size=12.5, color=PURPLE, bold=True,
                 align=PP_ALIGN.RIGHT, margin=0)
        y += 0.87
    add_text(slide, "Always free", 1.08, 5.49, 1.10, 0.25, size=10.5, color=GREEN, bold=True, margin=0)
    add_text(slide, "Emergency help • safety screen • risk alerts", 2.10, 5.47, 2.17, 0.50,
             size=10.2, color=INK, margin=0)
    add_text(slide, "Clinicians use the platform free and may join a legally reviewed partner programme.",
             1.05, 6.00, 3.31, 0.32, size=9.0, color=MUTED, align=PP_ALIGN.CENTER, margin=0)

    add_heading_band(slide, "BASE-CASE FORECAST", 5.07, 1.42, 2.25, color=CORAL)
    add_box(slide, 5.02, 1.84, 7.58, 4.55, fill=PEACH)
    years = [("2027", 0.099, "$99k"), ("2028", 0.873, "$873k"), ("2029", 1.90, "$1.90M")]
    maxv = 1.90
    start_x = 5.85
    for i, (year, val, label) in enumerate(years):
        x = start_x + i * 2.05
        bar_h = 2.63 * (val / maxv)
        add_box(slide, x, 5.32 - bar_h, 1.08, bar_h, fill=[CORAL, PURPLE, NAVY][i], line=None, radius=False)
        add_text(slide, label, x - 0.25, 5.07 - bar_h, 1.58, 0.28, size=12, color=NAVY, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        add_text(slide, year, x - 0.25, 5.48, 1.58, 0.28, size=11, color=INK, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, "Projected revenue", 9.96, 2.23, 2.13, 0.25, size=10.5, color=MUTED,
             align=PP_ALIGN.CENTER, margin=0)
    add_metric(slide, "Oct 2027", "planned first operating-profit month", 9.73, 2.68, 2.59,
               fill=WHITE, value_color=DEEP_PURPLE)
    add_metric(slide, "76%", "3-year gross margin assumption", 9.73, 3.93, 2.59,
               fill=WHITE, value_color=GREEN)
    add_text(slide, "PLANNING ASSUMPTIONS — NOT ACTUAL REVENUE", 5.34, 5.93, 6.96, 0.27,
             size=10.8, color=RED, bold=True, align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, "Key sensitivity: the base plan assumes up to 150 paying patients per mature Egyptian doctor; pricing and adoption must be validated.",
             0.79, 6.59, 11.73, 0.22, size=7.7, color=MUTED, align=PP_ALIGN.CENTER, margin=0)


def slide_gtm(prs: Presentation):
    slide = base_slide(prs, "Slide 10: Go-to-Market Plan",
                       "Clinician-led growth, country by country", "10")

    countries = [
        ("EGYPT", "JAN–APR 2027", "Pilot with the clinical partner, then 10–15 psychiatrists in Cairo and Alexandria.",
         "Paid launch planned: Apr 2027", CORAL, CORAL_SOFT),
        ("UAE", "FROM JUL 2027", "One or two licensed clinic partners in Dubai and Abu Dhabi; local data hosting.",
         "Scale only after Egypt gate", PURPLE, LAVENDER),
        ("SAUDI ARABIA", "FROM JAN 2028", "Enter through a licensed clinic group or health-tech partner with in-country hosting.",
         "Partner-led regulatory entry", NAVY, PEACH),
    ]
    x = 0.67
    for name, when, body, gate, accent, fill in countries:
        add_box(slide, x, 1.62, 3.88, 3.76, fill=fill, line=accent)
        add_pill(slide, name, x + 0.35, 1.93, 1.70, color=accent)
        add_text(slide, when, x + 0.37, 2.48, 3.14, 0.30, size=11.5, color=accent, bold=True, margin=0)
        add_text(slide, body, x + 0.37, 3.01, 3.14, 1.12, size=13, color=INK, bold=True,
                 valign=MSO_ANCHOR.MIDDLE, margin=0)
        add_text(slide, gate, x + 0.37, 4.63, 3.14, 0.42, size=10.5, color=accent, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        x += 4.08

    add_heading_band(slide, "ACQUISITION LOOP", 0.72, 5.73, 1.82, color=PURPLE)
    steps = [("1", "Psychiatrist invites patient"), ("2", "Patient activates daily follow-up"),
             ("3", "Patient adds trusted relatives"), ("4", "Evidence improves retention & referrals")]
    x = 2.84
    for i, (num, text) in enumerate(steps):
        add_circle_label(slide, num, x, 5.68, 0.48, fill=[CORAL, PURPLE, NAVY, GREEN][i], size=12)
        add_text(slide, text, x + 0.57, 5.70, 1.90, 0.48, size=9.5, color=INK, bold=True,
                 valign=MSO_ANCHOR.MIDDLE, margin=0)
        if i < len(steps) - 1:
            connector(slide, x + 2.48, 5.94, x + 2.68, 5.94, color=PURPLE, width=1.7)
        x += 2.67


def slide_roadmap(prs: Presentation):
    slide = base_slide(prs, "Slide 11: Roadmap / Key Milestones",
                       "Scale only after measurable safety and retention gates", "11")
    # central timeline
    line = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(1.05), Inches(3.52), Inches(12.20), Inches(3.52))
    set_line(line, PURPLE, 3)
    milestones = [
        (1.12, "JAN 2027", "Company setup\nPilot starts", CORAL, 1.57, 2.02),
        (3.22, "APR 2027", "Paid Egypt\nlaunch", PURPLE, 1.86, 4.02),
        (5.46, "SEP 2027", "GATE 1\n20 doctors • 600 paying\n60% 3-month retention", NAVY, 2.12, 1.90),
        (8.10, "DEC 2027", "GATE 2\nEgypt break-even\n8 UAE doctors", GREEN, 2.10, 4.02),
        (10.55, "JAN 2028", "Saudi entry\nvia licensed partner", CORAL, 2.05, 1.98),
    ]
    for x, date, body, color, w, y in milestones:
        add_circle_label(slide, "", x, 3.28, 0.48, fill=color)
        add_box(slide, x - 0.52, y, w, 1.17, fill=LAVENDER if y < 3 else PEACH, line=color)
        add_text(slide, date, x - 0.37, y + 0.14, w - 0.30, 0.24, size=10.5, color=color, bold=True,
                 align=PP_ALIGN.CENTER, margin=0)
        add_text(slide, body, x - 0.39, y + 0.46, w - 0.26, 0.56, size=9.8, color=INK, bold=True,
                 align=PP_ALIGN.CENTER, valign=MSO_ANCHOR.MIDDLE, margin=0)
        if y < 3:
            connector(slide, x + 0.24, y + 1.17, x + 0.24, 3.27, color=color, width=1.6)
        else:
            connector(slide, x + 0.24, 3.76, x + 0.24, y, color=color, width=1.6)

    add_box(slide, 0.77, 5.79, 11.80, 0.72, fill=NAVY)
    add_text(slide, "ENABLERS", 1.03, 6.00, 1.10, 0.24, size=10.5, color=WHITE, bold=True, margin=0)
    add_text(slide, "Clinical research partner  •  legal & data residency review  •  security audit  •  health-compatible AI provider",
             2.20, 5.98, 9.95, 0.28, size=11.0, color=WHITE, bold=True, align=PP_ALIGN.CENTER, margin=0)


def slide_team(prs: Presentation):
    slide = base_slide(prs, "Slide 12: Founders’ Story & Key Team Members",
                       "Built by technology and clinical owners together", "12")
    add_box(slide, 0.67, 1.45, 5.84, 4.96, fill=LAVENDER)
    add_circle_label(slide, "FN", 1.02, 1.91, 1.15, fill=PURPLE, size=22)
    add_text(slide, "[FOUNDER NAME]", 2.44, 1.90, 3.55, 0.35, size=18, color=NAVY, bold=True, margin=0)
    add_text(slide, "Founder • CEO • Product & Technology", 2.44, 2.37, 3.55, 0.30, size=11.5, color=PURPLE, bold=True, margin=0)
    add_rich_lines(slide, [
        ("Owns", " product delivery, AI workflow and platform engineering."),
        ("Background", " embedded/software engineering; designed and built the working prototype."),
        ("Mission", " make the weeks between appointments safer and more useful."),
    ], 1.03, 3.10, 5.01, 1.75, size=12.2, spacing=9)
    add_text(slide, "Add a two-sentence authentic founder story here.", 1.08, 5.52, 4.96, 0.36,
             size=11, color=MUTED, italic=True, align=PP_ALIGN.CENTER, margin=0)

    add_box(slide, 6.81, 1.45, 5.82, 4.96, fill=CORAL_SOFT)
    add_circle_label(slide, "CL", 7.15, 1.91, 1.15, fill=CORAL, size=22)
    add_text(slide, "[CLINICAL LEAD NAME]", 8.58, 1.90, 3.55, 0.35, size=18, color=NAVY, bold=True, margin=0)
    add_text(slide, "Psychiatrist • Clinical Safety & Protocols", 8.58, 2.37, 3.55, 0.30, size=11.5, color=CORAL, bold=True, margin=0)
    add_rich_lines(slide, [
        ("Owns", " clinical protocols, risk thresholds and safety review."),
        ("Guides", " synthetic cases, pilot design and clinician feedback."),
        ("Human authority", " keeps diagnosis and treatment decisions with the clinician."),
    ], 7.16, 3.10, 5.00, 1.75, size=12.2, spacing=9)
    add_text(slide, "Add credentials, licence and relevant clinical experience.", 7.20, 5.52, 4.96, 0.36,
             size=11, color=MUTED, italic=True, align=PP_ALIGN.CENTER, margin=0)
    add_text(slide, "NEXT GAPS: regulatory/legal • outcome research • clinic partnerships • security & compliance",
             0.91, 6.58, 11.58, 0.26, size=10.2, color=DEEP_PURPLE, bold=True,
             align=PP_ALIGN.CENTER, margin=0)


def slide_thanks(prs: Presentation):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = rgb(WHITE)
    add_picture_contain(slide, ASSET_DIR / "template-wave.png", 8.8, 0.0, 4.53, 1.92)
    add_picture_contain(slide, ASSET_DIR / "competition-mark.png", 0.36, 6.66, 2.25, 0.64)
    add_text(slide, "HELP US MAKE THE WEEKS\nBETWEEN APPOINTMENTS SAFER.",
             0.82, 0.96, 8.55, 1.58, size=31, color=NAVY, bold=True, margin=0)
    add_text(slide, "Itmen turns daily signals into consented action — while the clinician remains in control.",
             0.86, 2.89, 8.10, 0.66, size=17, color=PURPLE, bold=True, margin=0)
    add_pill(slide, "CALL TO ACTION", 0.86, 4.02, 1.70, color=CORAL)
    add_text(slide, "We are seeking licensed clinic partners for a supervised pilot in Egypt and the UAE.",
             0.86, 4.51, 8.00, 0.78, size=21, color=INK, bold=True, margin=0)
    add_text(slide, "[Founder email]  •  etamman.com", 0.88, 5.64, 6.56, 0.36, size=13.2, color=MUTED, margin=0)

    add_box(slide, 9.47, 1.82, 2.92, 3.94, fill=LAVENDER, line=PURPLE)
    add_picture_contain(slide, ASSET_DIR / "etamman-qr.png", 9.83, 2.21, 2.20, 2.20)
    add_text(slide, "TRY THE WORKING PROTOTYPE", 9.69, 4.68, 2.48, 0.28, size=9.4, color=NAVY, bold=True,
             align=PP_ALIGN.CENTER, margin=0)
    link = add_text(slide, "etamman.com", 9.69, 5.08, 2.48, 0.34, size=14, color=PURPLE, bold=True,
                    align=PP_ALIGN.CENTER, margin=0)
    link.text_frame.paragraphs[0].runs[0].hyperlink.address = "https://etamman.com/"


def set_core_properties(prs: Presentation) -> None:
    props = prs.core_properties
    props.title = "Itmen — Create AI Agents Championship Pitch Deck"
    props.subject = "Business concept, working AI agent prototype and commercial viability"
    props.author = "Itmen"
    props.keywords = "Itmen, mental health, AI agent, care circle, pitch deck"
    props.comments = "Built from the official 2026 Create AI Agents submission guide theme."


def build() -> Path:
    ensure_assets()
    prs = Presentation()
    prs.slide_width = SLIDE_W
    prs.slide_height = SLIDE_H
    set_core_properties(prs)

    slide_cover(prs)
    slide_business(prs)
    slide_problem(prs)
    slide_market(prs)
    slide_demo(prs)
    slide_architecture(prs)
    slide_metrics(prs)
    slide_validation(prs)
    slide_competition(prs)
    slide_revenue(prs)
    slide_gtm(prs)
    slide_roadmap(prs)
    slide_team(prs)
    slide_thanks(prs)

    prs.save(OUT)
    return OUT


if __name__ == "__main__":
    path = build()
    print(path)

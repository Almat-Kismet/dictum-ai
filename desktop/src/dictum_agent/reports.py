import json
import re
from dataclasses import dataclass

_AI_NOTE_START = "* Сгенерировано ИИ."
_LEGACY_NOTE = re.compile(r"\r?\n\s*\r?\n---\r?\n(?=\* Сгенерировано ИИ\.)")
_JSON_FENCE = re.compile(r"```(?:json)?\s*\n(.*?)\n```", re.IGNORECASE | re.DOTALL)
# Keep the legacy heading vocabulary aligned with frontend/src/recording/reportSections.ts.
_LEGACY_HEADING = re.compile(
    r"(Жалобы|Анамнез|Анамнез заболевания|Анамнез жизни|Объективный статус|"
    r"Объективный осмотр|Заключение|Диагноз|Предварительный диагноз|Рекомендации|"
    r"Назначения|Динамика состояния|Результаты обследований|Шағымдары|Анамнезі|"
    r"Объективті статус|Қорытынды|Ұсынымдар)(?::[ \t]*(.*))?",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ReportSection:
    title: str
    content: str


@dataclass(frozen=True)
class Report:
    sections: tuple[ReportSection, ...]
    note: str = ""


def parse_report(text: str | None) -> Report | None:
    if text is None or not text.strip() or text.strip() == "Decryption Error":
        return None

    legacy_note = _LEGACY_NOTE.search(text)
    body = text[: legacy_note.start()] if legacy_note else text
    notes = [text[legacy_note.end() :].strip()] if legacy_note else []
    sections = _json_sections(body.strip())
    if sections is None:
        sections = _legacy_sections(body)
    elif (
        sections
        and not sections[-1].title.strip()
        and sections[-1].content.startswith(_AI_NOTE_START)
    ):
        notes.insert(0, sections[-1].content)
        sections = sections[:-1]

    if not any(section.content.strip() for section in sections):
        return None
    return Report(sections, "\n\n".join(notes))


def _json_sections(body: str) -> tuple[ReportSection, ...] | None:
    fenced = _JSON_FENCE.fullmatch(body)
    try:
        report = json.loads(fenced[1] if fenced else body)
    except (ValueError, RecursionError):
        return None
    raw_sections = report.get("sections") if isinstance(report, dict) else None
    if not isinstance(raw_sections, list):
        return None
    if not all(
        isinstance(section, dict)
        and isinstance(section.get("title"), str)
        and isinstance(section.get("content"), str)
        for section in raw_sections
    ):
        return None
    return tuple(ReportSection(section["title"], section["content"]) for section in raw_sections)


def _legacy_sections(body: str) -> tuple[ReportSection, ...]:
    lines = body.strip().splitlines()
    headings = [
        (index, heading)
        for index, line in enumerate(lines)
        if (heading := _LEGACY_HEADING.fullmatch(line.strip()))
    ]
    if len(headings) < 2 or any(line.strip() for line in lines[: headings[0][0]]):
        return (ReportSection("", body),)
    ends = [index for index, _ in headings[1:]] + [len(lines)]
    return tuple(
        ReportSection(heading[1], "\n".join([heading[2] or "", *lines[start + 1 : end]]).strip())
        for (start, heading), end in zip(headings, ends)
    )

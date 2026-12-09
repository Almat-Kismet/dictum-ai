from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from dictum_agent.reports import Report, parse_report


@dataclass(frozen=True)
class Consultation:
    job_id: str
    created_at: datetime
    status: str


@dataclass(frozen=True)
class ConsultationResult:
    status: Literal["done", "error", "processing", "unavailable"]
    report: Report | None = None


def parse_consultation_result(data: dict) -> ConsultationResult:
    status = data.get("status")
    text = data.get("result_text")
    if not isinstance(status, str) or not status.strip():
        raise ValueError("Invalid consultation status")
    if text is not None and not isinstance(text, str):
        raise ValueError("Invalid consultation report")
    if status == "done":
        return ConsultationResult("done", parse_report(text))
    if status == "error":
        return ConsultationResult("error")
    return ConsultationResult("processing")


def parse_history(data: object) -> tuple[Consultation, ...]:
    if not isinstance(data, list):
        raise ValueError("Expected a list of consultations")
    consultations: list[Consultation] = []
    seen: set[str] = set()
    for entry in data:
        if not isinstance(entry, dict):
            raise ValueError("Expected a consultation object")
        job_id = entry.get("job_id")
        timestamp = entry.get("created_at")
        status = entry.get("status")
        if (
            not isinstance(job_id, str)
            or not job_id.strip()
            or job_id in seen
            or not isinstance(timestamp, str)
            or not isinstance(status, str)
            or not status.strip()
        ):
            raise ValueError("Invalid consultation metadata")
        created_at = datetime.fromisoformat(timestamp)
        if created_at.utcoffset() is None:
            raise ValueError("Expected a consultation timestamp with a UTC offset")
        seen.add(job_id)
        consultations.append(Consultation(job_id, created_at, status))
    consultations.sort(key=lambda consultation: consultation.created_at, reverse=True)
    return tuple(consultations)

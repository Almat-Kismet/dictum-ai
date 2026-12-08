from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class Consultation:
    job_id: str
    created_at: datetime
    status: str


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

export interface ReportSection {
  id: string;
  title: string;
  text: string;
}

export interface Recording {
  id: string;
  title: string;
  createdAt: string;
  status: "done" | "processing" | "error";
  sections: ReportSection[];
}

// Fictional examples only. No clinical or account data is fetched or persisted.
const sections: ReportSection[] = [
  {
    id: "complaints",
    title: "Жалобы",
    text: "На периодическую головную боль, повышенную утомляемость и нарушение сна.",
  },
  {
    id: "history",
    title: "Анамнез",
    text: "Со слов пациента, симптомы беспокоят в течение последней недели. Связывает их появление с изменением режима сна. Ранее по этому поводу не обращался.",
  },
  {
    id: "examination",
    title: "Объективный статус",
    text: "Общее состояние удовлетворительное. Сознание ясное. Данные объективного осмотра в записи не указаны.",
  },
  {
    id: "diagnosis",
    title: "Заключение",
    text: "Предварительное заключение в записи не указано.",
  },
  {
    id: "recommendations",
    title: "Рекомендации",
    text: "В записи не указаны.",
  },
];

export const demoRecordings: Recording[] = [
  {
    id: "consultation-1",
    title: "Первичная консультация",
    createdAt: "2026-11-29T09:30:00+05:00",
    status: "done",
    sections,
  },
  {
    id: "consultation-2",
    title: "Повторная консультация",
    createdAt: "2026-11-29T08:45:00+05:00",
    status: "done",
    sections: [
      {
        id: "complaints",
        title: "Жалобы",
        text: "На момент повторной консультации активных жалоб не предъявляет.",
      },
      {
        id: "history",
        title: "Анамнез",
        text: "Повторное обращение. Со слов пациента, отмечает улучшение самочувствия.",
      },
      {
        id: "recommendations",
        title: "Рекомендации",
        text: "Дальнейшие рекомендации в записи не указаны.",
      },
    ],
  },
  {
    id: "consultation-3",
    title: "Консультация",
    createdAt: "2026-11-29T08:15:00+05:00",
    status: "processing",
    sections: [],
  },
  {
    id: "consultation-4",
    title: "Консультация",
    createdAt: "2026-11-29T07:40:00+05:00",
    status: "error",
    sections: [],
  },
];

export function formatDate(value: string, withTime = false): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(withTime ? ({ hour: "2-digit", minute: "2-digit" } as const) : {}),
  }).format(new Date(value));
}

import type { ReportSection } from "../workspace/demo";

export function reportSections(text: string): ReportSection[] {
  // Older reports contain a plain-text watermark appended after the JSON.
  const watermark = /\r?\n\s*\r?\n---\r?\n(?=\* Сгенерировано ИИ\.)/.exec(text);
  const body = (watermark ? text.slice(0, watermark.index) : text).trim();
  const withWatermark = (sections: ReportSection[]): ReportSection[] =>
    watermark
      ? [
          ...sections,
          {
            id: "watermark",
            title: "",
            text: text.slice(watermark.index + watermark[0].length).trim(),
          },
        ]
      : sections;
  const json = body.replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1");
  try {
    const report: unknown = JSON.parse(json);
    if (
      report !== null &&
      typeof report === "object" &&
      "sections" in report &&
      Array.isArray(report.sections) &&
      report.sections.length > 0 &&
      report.sections.every(
        (section: unknown) =>
          section !== null &&
          typeof section === "object" &&
          "title" in section &&
          typeof section.title === "string" &&
          "content" in section &&
          typeof section.content === "string",
      )
    ) {
      const sections: ReportSection[] = report.sections.map(
        (section, index) => ({
          id: `section-${index}`,
          title: section.title,
          text: section.content,
        }),
      );
      return withWatermark(sections);
    }
  } catch {
    // Legacy plain text and malformed JSON remain visible without data loss.
  }
  // Legacy reports use both standalone headings and "Heading: content" lines.
  // Match known headings at line starts only, so prose and unknown formats stay intact.
  const heading =
    /^(Жалобы|Анамнез|Анамнез заболевания|Анамнез жизни|Объективный статус|Объективный осмотр|Заключение|Диагноз|Предварительный диагноз|Рекомендации|Назначения|Динамика состояния|Результаты обследований|Шағымдары|Анамнезі|Объективті статус|Қорытынды|Ұсынымдар)(?::[ \t]*(.*))?$/i;
  const lines = body.split(/\r?\n/);
  const found = lines
    .map((line, index) => ({ match: line.trim().match(heading), index }))
    .filter((item) => item.match);
  if (found.length < 2 || lines.slice(0, found[0].index).join("\n").trim())
    return [{ id: "report", title: "", text }];
  return withWatermark(
    found.map((item, index) => ({
      id: `section-${index}`,
      title: item.match![1],
      text: [
        item.match![2] ?? "",
        ...lines.slice(item.index + 1, found[index + 1]?.index ?? lines.length),
      ]
        .join("\n")
        .trim(),
    })),
  );
}

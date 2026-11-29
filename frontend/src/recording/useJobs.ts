import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../auth/api";
import type { Recording, ReportSection } from "../workspace/demo";
import { recordingApi } from "./api";
import type { Job } from "./api";

export function reportSections(text: string): ReportSection[] {
  // Older reports contain a plain-text watermark appended after the JSON.
  const watermark = /\r?\n\s*\r?\n---\r?\n(?=\* Сгенерировано ИИ\.)/.exec(text);
  const body = (watermark ? text.slice(0, watermark.index) : text).trim();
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
      if (watermark)
        sections.push({
          id: "watermark",
          title: "",
          text: text.slice(watermark.index + watermark[0].length).trim(),
        });
      return sections;
    }
  } catch {
    // Legacy plain text and malformed JSON remain visible without data loss.
  }
  // Only split standalone, known headings in legacy plain-text reports.
  const heading =
    /^(Жалобы|Анамнез|Анамнез заболевания|Анамнез жизни|Объективный статус|Объективный осмотр|Заключение|Диагноз|Предварительный диагноз|Рекомендации|Назначения|Динамика состояния|Результаты обследований|Шағымдары|Анамнезі|Объективті статус|Қорытынды|Ұсынымдар):?$/i;
  const lines = text.split(/\r?\n/);
  const found = lines
    .map((line, index) => ({ match: line.trim().match(heading), index }))
    .filter((item) => item.match);
  if (found.length < 2 || lines.slice(0, found[0].index).join("\n").trim())
    return [{ id: "report", title: "", text }];
  return found.map((item, index) => ({
    id: `section-${index}`,
    title: item.match![1],
    text: lines
      .slice(item.index + 1, found[index + 1]?.index ?? lines.length)
      .join("\n")
      .trim(),
  }));
}
function toRecording(job: Job): Recording {
  return {
    id: job.job_id,
    title: "Консультация",
    createdAt: job.created_at,
    status:
      job.status === "done"
        ? "done"
        : job.status === "error"
          ? "error"
          : "processing",
    sections:
      job.result_text && job.result_text !== "Decryption Error"
        ? reportSections(job.result_text)
        : [],
  };
}
export function useJobs(id?: string) {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    setLoading(true);
    setError("");
    const load = async () => {
      try {
        const jobs = await recordingApi.history(controller.signal);
        if (id) {
          const result = await recordingApi.status(id, controller.signal);
          const job = jobs.find((item) => item.job_id === id);
          if (job) Object.assign(job, result);
          else
            jobs.unshift({
              ...result,
              job_id: id,
              created_at: new Date().toISOString(),
            });
          if (
            result.status === "done" &&
            (!result.result_text || result.result_text === "Decryption Error")
          )
            throw new Error(
              "Не удалось получить текст протокола. Попробуйте ещё раз.",
            );
        }
        if (controller.signal.aborted) return;
        setRecordings(jobs.map(toRecording));
        setError("");
        if (
          jobs.some(
            (job) =>
              job.status !== "done" &&
              job.status !== "error" &&
              (!id || job.job_id === id),
          )
        )
          timer = window.setTimeout(() => void load(), 3000);
      } catch (error) {
        if (controller.signal.aborted) return;
        setError(
          error instanceof ApiError && [404, 410].includes(error.status)
            ? "Запись не найдена или срок её хранения истёк."
            : error instanceof ApiError && error.status === 401
              ? "Сессия истекла. Войдите заново."
              : error instanceof Error
                ? error.message
                : "Не удалось загрузить записи.",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, version]);
  return { recordings, loading, error, refresh };
}

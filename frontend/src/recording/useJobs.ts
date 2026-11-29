import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../auth/api";
import type { Recording } from "../workspace/demo";
import { recordingApi } from "./api";
import type { Job } from "./api";
import { reportSections } from "./reportSections";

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

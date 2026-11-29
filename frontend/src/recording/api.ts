import { request } from "../auth/api";

export const stages = {
  queued: [10, "В очереди на обработку"],
  processing_upload: [20, "Аудиозапись принята"],
  processing_validation: [30, "Проверяем запись"],
  processing_compression: [45, "Подготавливаем аудио"],
  processing_transcription: [65, "Распознаём речь"],
  processing_llm: [85, "Формируем протокол приёма"],
  done: [100, "Протокол готов"],
  error: [0, "Не удалось обработать запись"],
} as const;
export type JobStatus = keyof typeof stages;
export interface JobResult {
  status: JobStatus;
  result_text: string | null;
}
export interface Job extends JobResult {
  job_id: string;
  created_at: string;
}
const validResult = (data: Record<string, unknown>) =>
  typeof data.status === "string" &&
  Object.hasOwn(stages, data.status) &&
  (data.result_text === null || typeof data.result_text === "string");

export const recordingApi = {
  history: (signal?: AbortSignal) =>
    request<Job[]>(
      "/jobs/history",
      { signal },
      (data) =>
        Array.isArray(data) &&
        data.every(
          (job: Job) =>
            validResult(job as unknown as Record<string, unknown>) &&
            typeof job.job_id === "string" &&
            Number.isFinite(Date.parse(job.created_at)),
        ),
    ),
  status: (id: string, signal?: AbortSignal) =>
    request<JobResult>(
      `/status/${encodeURIComponent(id)}`,
      { signal },
      validResult,
    ),
  upload: async (pending: PendingAudio, signal: AbortSignal) => {
    const { token } = await request<{ token: string }>(
      "/auth/token",
      { signal },
      (data) => typeof data.token === "string",
    );
    const form = new FormData();
    const extension = pending.blob.type.includes("mp4")
      ? "m4a"
      : pending.blob.type.includes("ogg")
        ? "ogg"
        : "webm";
    form.append("file", pending.blob, `consultation.${extension}`);
    form.append("user_instruction", pending.instruction);
    form.append("patient_consent", "true");
    return request<{ job_id: string; status: string }>(
      "/upload",
      {
        method: "POST",
        signal,
        headers: { "x-upload-token": token, "x-request-id": pending.id },
        body: form,
      },
      (data) =>
        typeof data.job_id === "string" && typeof data.status === "string",
    );
  },
  audit: (
    action:
      | "audio_paused"
      | "audio_deleted_before_upload"
      | "text_copied"
      | "prompt_changed",
    jobId?: string,
  ) =>
    request("/audit/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, job_id: jobId }),
    }).catch(() => undefined),
};

export interface PendingAudio {
  userId: string;
  id: string;
  blob: Blob;
  instruction: string;
  timestamp: number;
}

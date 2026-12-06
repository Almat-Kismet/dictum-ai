import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ApiError } from "../auth/api";
import { AudioCapture, MAX_BYTES, MAX_SECONDS } from "./capture";
import { recordingApi, stages } from "./api";
import type { PendingAudio } from "./api";
import { AUDIO_TTL, audioCache, recalledJob, rememberJob } from "./cache";

type Phase =
  | "idle"
  | "requesting"
  | "recording"
  | "paused"
  | "stopping"
  | "uploading"
  | "processing"
  | "done"
  | "error";
interface State {
  phase: Phase;
  seconds: number;
  progress: number;
  label: string;
  message: string;
  jobId: string | null;
}
const initial: State = {
  phase: "idle",
  seconds: 0,
  progress: 0,
  label: "",
  message: "",
  jobId: null,
};
const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Не удалось выполнить действие. Попробуйте ещё раз.";
function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401)
      return "Сессия истекла. Войдите заново, чтобы продолжить.";
    if (error.status === 402)
      return "Подписка неактивна. Продлите доступ и повторите отправку.";
    if (error.status === 404 || error.status === 410)
      return "Запись недоступна или срок её хранения истёк.";
    if (error.status === 403)
      return "Нет доступа к записи или отправке. Проверьте аккаунт и повторите попытку.";
    if (error.status === 413) return "Размер аудиозаписи превышает 40 МБ.";
  }
  return errorMessage(error);
}
interface RecordingState extends State {
  restoring: boolean;
  consent: boolean;
  setConsent: (value: boolean) => void;
  start: (instruction: string) => Promise<void>;
  pause: () => void;
  resume: () => void;
  send: () => Promise<void>;
  discard: () => Promise<void>;
  clearRecording: () => Promise<void>;
  reset: () => void;
  retry: () => void;
  analyser: AnalyserNode | null;
  canRetry: boolean;
  canResume: boolean;
}
const Context = createContext<RecordingState | null>(null);

export function RecordingProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const [state, setState] = useState<State>(initial);
  const stateRef = useRef(state);
  const [consent, setConsent] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [pending, setPending] = useState<PendingAudio | null>(null);
  const capture = useRef<AudioCapture | null>(null);
  const instructionRef = useRef("");
  const mounted = useRef(true);
  const change = (update: Partial<State>) => {
    if (!mounted.current) return;
    stateRef.current = { ...stateRef.current, ...update };
    setState(stateRef.current);
  };

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    void audioCache
      .load(userId)
      .catch(() => undefined)
      .then((audio) => {
        if (cancelled) return;
        const jobId = recalledJob(userId);
        // A known accepted job always takes priority over a leftover backup.
        if (jobId) {
          change({
            phase: "processing",
            jobId,
            progress: 10,
            label: "Восстанавливаем обработку",
          });
          void audioCache.clear(userId).catch(() => undefined);
        } else if (audio) {
          setPending(audio);
          change({
            phase: "uploading",
            message:
              "Восстановлена неотправленная запись. Возобновляем отправку.",
          });
        }
        setRestoring(false);
      });
    return () => {
      cancelled = true;
      mounted.current = false;
      capture.current?.dispose();
    };
  }, [userId]);

  useEffect(() => {
    if (state.phase !== "recording") return;
    const tick = () => {
      const current = capture.current;
      if (!current) return;
      const seconds = Math.min(current.seconds, MAX_SECONDS);
      change({ seconds });
      if (seconds >= MAX_SECONDS || current.bytes >= MAX_BYTES - 1024 * 1024) {
        try {
          current.pause();
        } catch {
          /* the recorder may have stopped itself */
        }
        change({
          phase: "paused",
          message:
            "Достигнут лимит записи. Отправьте консультацию на обработку.",
        });
      }
    };
    const interval = window.setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [state.phase]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible")
        void capture.current?.requestWakeLock();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (
        ["requesting", "recording", "paused", "stopping", "uploading"].includes(
          stateRef.current.phase,
        ) ||
        pending
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(
      () => {
        void audioCache.clear(userId).catch(() => undefined);
        change({
          message:
            "Срок резервного хранения истёк. Аудио доступно в этой вкладке: не закрывайте её до отправки.",
        });
      },
      Math.max(0, pending.timestamp + AUDIO_TTL - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pending, userId]);

  useEffect(() => {
    if (state.phase !== "uploading" || !pending) return;
    const controller = new AbortController();
    let timer = 0;
    let failures = 0;
    const attempt = async () => {
      try {
        change({ label: "Отправляем аудиозапись", progress: 5 });
        const response = await recordingApi.upload(pending, controller.signal);
        if (controller.signal.aborted || stateRef.current.phase !== "uploading")
          return;
        // Remember acceptance before deleting the backup, including on reload.
        rememberJob(userId, response.job_id);
        setPending(null);
        change({
          phase: "processing",
          jobId: response.job_id,
          progress: 10,
          label: stages.queued[1],
          message: "",
        });
        void audioCache.clear(userId).catch(() => undefined);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (
          error instanceof ApiError &&
          (error.status === 0 || error.status === 429 || error.status >= 500)
        ) {
          const delay =
            error.status === 429
              ? error.retryAfter * 1000
              : Math.min(30_000, 3000 * 2 ** Math.min(failures++, 4));
          change({
            label: "Ожидаем соединения",
            message:
              "Не удалось отправить запись. Повторим автоматически. Не закрывайте вкладку.",
          });
          timer = window.setTimeout(() => void attempt(), delay);
        } else change({ phase: "error", message: describeError(error) });
      }
    };
    void attempt();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [state.phase, pending, userId]);

  useEffect(() => {
    if (state.phase !== "processing" || !state.jobId) return;
    const controller = new AbortController();
    let timer = 0;
    const poll = async () => {
      try {
        const result = await recordingApi.status(
          state.jobId!,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.status === "done") {
          if (
            !result.result_text ||
            result.result_text === "Decryption Error"
          ) {
            change({
              phase: "error",
              message:
                "Не удалось получить текст протокола. Повторите получение результата.",
            });
          } else
            change({
              phase: "done",
              progress: 100,
              label: stages.done[1],
              message: "",
            });
          return;
        }
        if (result.status === "error") {
          rememberJob(userId, null);
          change({
            phase: "error",
            jobId: null,
            message:
              "Не удалось обработать аудиозапись. Начните новую консультацию. Запись с ошибкой доступна в истории.",
          });
          return;
        }
        const [progress, label] = stages[result.status];
        change({
          progress: Math.max(stateRef.current.progress, progress),
          label,
          message: "",
        });
        timer = window.setTimeout(() => void poll(), 2000);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (
          error instanceof ApiError &&
          (error.status === 0 || error.status === 429 || error.status >= 500)
        ) {
          change({
            message:
              "Связь с сервером прервалась. Обработка продолжается, ожидаем подключения.",
          });
          timer = window.setTimeout(
            () => void poll(),
            error.status === 429 ? error.retryAfter * 1000 : 5000,
          );
        } else {
          const unavailable =
            error instanceof ApiError && [403, 404, 410].includes(error.status);
          if (unavailable) rememberJob(userId, null);
          change({
            phase: "error",
            jobId: unavailable ? null : stateRef.current.jobId,
            message: describeError(error),
          });
        }
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [state.phase, state.jobId, userId]);

  const pause = () => {
    if (stateRef.current.phase !== "recording") return;
    try {
      capture.current?.pause();
      change({
        phase: "paused",
        seconds: capture.current?.seconds ?? stateRef.current.seconds,
      });
      void recordingApi.audit("audio_paused");
    } catch (error) {
      change({ message: errorMessage(error) });
    }
  };
  const start = async (instruction: string) => {
    if (!consent || restoring || stateRef.current.phase !== "idle") return;
    change({ phase: "requesting", message: "" });
    instructionRef.current = instruction;
    const current = new AudioCapture();
    capture.current = current;
    try {
      await current.start(() => {
        if (!["recording", "paused"].includes(stateRef.current.phase)) return;
        try {
          current.pause();
        } catch {
          /* already stopped */
        }
        change({
          phase: "paused",
          message:
            "Микрофон отключён. Попробуйте отправить записанную часть консультации.",
        });
      });
      if (!mounted.current) {
        current.dispose();
        return;
      }
      change({ phase: "recording", seconds: 0 });
    } catch (error) {
      current.dispose();
      capture.current = null;
      const message =
        error instanceof DOMException
          ? error.name === "NotAllowedError"
            ? "Разрешите доступ к микрофону в настройках браузера и попробуйте ещё раз."
            : "Не удалось включить микрофон. Проверьте подключение и настройки устройства."
          : errorMessage(error);
      change({ phase: "idle", message });
    }
  };
  const send = async () => {
    const current = capture.current;
    if (!["recording", "paused"].includes(stateRef.current.phase) || !current)
      return;
    change({ phase: "stopping", message: "" });
    try {
      const blob = await current.finish();
      if (!mounted.current || capture.current !== current) return;
      capture.current = null;
      if (!blob.size)
        throw new Error("Запись пуста. Начните новую консультацию.");
      if (blob.size > MAX_BYTES)
        throw new Error(
          "Размер записи превышает 40 МБ. Начните новую консультацию.",
        );
      const audio: PendingAudio = {
        id: crypto.randomUUID(),
        userId,
        blob,
        instruction: instructionRef.current,
        timestamp: Date.now(),
      };
      let message = "";
      try {
        await audioCache.save(audio);
      } catch {
        message =
          "Не удалось создать резервную копию. Не закрывайте вкладку до окончания отправки.";
      }
      if (!mounted.current || stateRef.current.phase !== "stopping") return;
      setPending(audio);
      change({
        phase: "uploading",
        progress: 3,
        label: "Подготавливаем отправку",
        message,
      });
    } catch (error) {
      if (stateRef.current.phase !== "stopping") return;
      change({
        phase: capture.current ? "paused" : "error",
        message: errorMessage(error),
      });
    }
  };
  const reset = () => {
    if (!["done", "error", "idle"].includes(stateRef.current.phase) || pending)
      return;
    capture.current?.dispose();
    capture.current = null;
    rememberJob(userId, null);
    setConsent(false);
    change(initial);
  };
  const clearRecording = async () => {
    capture.current?.dispose();
    capture.current = null;
    // Change phase synchronously to abort upload/poll effects before storage work.
    change(initial);
    setPending(null);
    setConsent(false);
    rememberJob(userId, null);
    await audioCache.clear(userId).catch(() => undefined);
  };
  const discard = async () => {
    await clearRecording();
    void recordingApi.audit("audio_deleted_before_upload");
  };
  return (
    <Context.Provider
      value={{
        ...state,
        restoring,
        consent,
        setConsent,
        start,
        pause,
        send,
        discard,
        clearRecording,
        reset,
        analyser: capture.current?.analyser ?? null,
        canRetry: !!pending || !!state.jobId,
        canResume:
          !!capture.current?.canResume &&
          state.seconds < MAX_SECONDS &&
          capture.current.bytes < MAX_BYTES - 1024 * 1024,
        resume: () => {
          if (
            stateRef.current.phase !== "paused" ||
            stateRef.current.seconds >= MAX_SECONDS ||
            (capture.current?.bytes ?? 0) >= MAX_BYTES - 1024 * 1024
          )
            return;
          try {
            capture.current?.resume();
            change({ phase: "recording", message: "" });
          } catch (error) {
            change({ message: errorMessage(error) });
          }
        },
        retry: () => {
          if (stateRef.current.phase === "error")
            change({
              phase: pending ? "uploading" : "processing",
              message: "",
            });
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useRecording() {
  const value = useContext(Context);
  if (!value) throw new Error("RecordingProvider is missing");
  return value;
}

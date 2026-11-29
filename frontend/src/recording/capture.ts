export const MAX_SECONDS = 3600;
export const MAX_BYTES = 40 * 1024 * 1024;

/** Owns browser resources; no React component owns the microphone directly. */
export class AudioCapture {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private chunks: Blob[] = [];
  private elapsed = 0;
  private started = 0;
  private running = false;
  private wakeLock: WakeLockSentinel | null = null;
  private disposed = false;
  bytes = 0;
  analyser: AnalyserNode | null = null;

  get seconds(): number {
    return Math.floor(
      (this.elapsed + (this.running ? Date.now() - this.started : 0)) / 1000,
    );
  }
  get canResume(): boolean {
    return (
      this.recorder?.state === "paused" &&
      !!this.stream
        ?.getAudioTracks()
        .some((track) => track.readyState === "live")
    );
  }
  async start(onInterrupted: () => void): Promise<void> {
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    )
      throw new Error(
        "Запись недоступна. Откройте сайт по HTTPS в браузере с поддержкой записи аудио.",
      );
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (this.disposed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    const mimeType = [
      "audio/webm;codecs=opus",
      "audio/mp4",
      "audio/ogg;codecs=opus",
      "audio/webm",
    ].find((type) => MediaRecorder.isTypeSupported(type));
    this.recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: 64_000,
    });
    this.recorder.ondataavailable = (event) => {
      if (event.data.size) {
        this.chunks.push(event.data);
        this.bytes += event.data.size;
      }
    };
    this.recorder.onerror = onInterrupted;
    stream
      .getAudioTracks()
      .forEach((track) => track.addEventListener("ended", onInterrupted));
    try {
      this.context = new AudioContext();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 256;
      this.context.createMediaStreamSource(stream).connect(this.analyser);
      void this.context.resume().catch(() => undefined);
    } catch {
      /* A visualizer failure must not prevent audio capture. */
    }
    this.recorder.start(1000);
    this.running = true;
    this.started = Date.now();
    void this.requestWakeLock();
  }
  pause(): void {
    if (!this.running) return;
    if (this.recorder?.state === "recording") this.recorder.pause();
    this.elapsed += Date.now() - this.started;
    this.running = false;
    this.releaseWakeLock();
  }
  resume(): void {
    if (this.recorder?.state !== "paused")
      throw new Error("Микрофон отключён. Отправьте сохранённую часть записи.");
    this.recorder.resume();
    this.started = Date.now();
    this.running = true;
    void this.requestWakeLock();
  }
  async requestWakeLock(): Promise<void> {
    if (
      !this.running ||
      document.visibilityState !== "visible" ||
      this.wakeLock
    )
      return;
    try {
      const lock = await navigator.wakeLock?.request("screen");
      if (!lock) return;
      if (!this.running || this.disposed) {
        void lock.release().catch(() => undefined);
        return;
      }
      this.wakeLock = lock;
      lock.addEventListener("release", () => {
        if (this.wakeLock === lock) this.wakeLock = null;
      });
    } catch {
      /* Optional on browsers and devices without screen wake locks. */
    }
  }
  private releaseWakeLock(): void {
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
  }
  async finish(): Promise<Blob> {
    this.pause();
    const recorder = this.recorder;
    if (!recorder) throw new Error("Аудиозапись не найдена.");
    if (recorder.state !== "inactive") {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(
          () =>
            reject(
              new Error(
                "Не удалось завершить запись. Попробуйте отправить ещё раз.",
              ),
            ),
          10_000,
        );
        recorder.onstop = () => {
          clearTimeout(timeout);
          resolve();
        };
        recorder.stop();
      });
    }
    const blob = new Blob(this.chunks, {
      type: recorder.mimeType || this.chunks[0]?.type || "audio/webm",
    });
    this.dispose();
    return blob;
  }
  dispose(): void {
    this.disposed = true;
    this.running = false;
    this.releaseWakeLock();
    if (this.recorder) {
      this.recorder.onerror = null;
      if (this.recorder.state !== "inactive") {
        try {
          this.recorder.stop();
        } catch {
          /* already stopped */
        }
      }
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close().catch(() => undefined);
    this.analyser = null;
    this.chunks = [];
  }
}

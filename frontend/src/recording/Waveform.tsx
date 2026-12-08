import { useEffect, useRef } from "react";

const BAR_COUNT = 49;
const SAMPLE_INTERVAL = 32;
const VISUAL_GAIN = 100;
const FULL_HEIGHT_RMS = 0.5;
const MAX_VISUAL_LEVEL = Math.log1p(FULL_HEIGHT_RMS * VISUAL_GAIN);

export function Waveform({
  analyser,
  active,
}: {
  analyser: AnalyserNode | null;
  active: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const data = new Float32Array(analyser?.fftSize ?? 256);
    const levels = new Array<number>(BAR_COUNT).fill(0);
    let frame = 0;
    let lastSample: number | null = null;
    let previousTime: number | null = null;
    let level = 0;
    let width = 0;
    let height = 0;

    const paint = () => {
      context.clearRect(0, 0, width, height);
      const step = width / BAR_COUNT;
      const barWidth = Math.min(5, step * 0.55);
      context.fillStyle = active ? "#33836c" : "#a7b5ac";
      levels.forEach((value, index) => {
        const barHeight = 4 + value * Math.max(0, height - 12);
        context.beginPath();
        context.roundRect(
          (index + 0.5) * step - barWidth / 2,
          (height - barHeight) / 2,
          barWidth,
          barHeight,
          barWidth / 2,
        );
        context.fill();
      });
    };
    const resize = () => {
      const bounds = element.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint();
    };
    const draw = (time: number) => {
      if (!active || !analyser || reduced.matches) return;
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const sample of data) sum += sample ** 2;
      const rms = Math.sqrt(sum / data.length);
      // Expand quiet sounds while keeping room for louder peaks.
      const target = Math.min(
        1,
        Math.log1p(rms * VISUAL_GAIN) / MAX_VISUAL_LEVEL,
      );
      const elapsed = Math.min(100, Math.max(0, time - (previousTime ?? time)));
      previousTime = time;
      const smoothing = 1 - Math.exp(-elapsed / (target > level ? 14 : 80));
      level += (target - level) * smoothing;
      if (lastSample === null || time - lastSample >= SAMPLE_INTERVAL) {
        levels.pop();
        levels.unshift(level);
        lastSample = time;
      }
      paint();
      frame = requestAnimationFrame(draw);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      levels.fill(0);
      level = 0;
      lastSample = null;
      previousTime = null;
      paint();
      if (active && analyser && !reduced.matches)
        frame = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    window.addEventListener("resize", resize);
    reduced.addEventListener("change", restart);
    resize();
    restart();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", resize);
      reduced.removeEventListener("change", restart);
    };
  }, [analyser, active]);
  return <canvas ref={canvas} className="audio-waveform" aria-hidden="true" />;
}

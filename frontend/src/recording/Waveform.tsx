import { useEffect, useRef } from "react";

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
    const data = new Uint8Array(analyser?.frequencyBinCount ?? 128);
    let frame = 0;
    const draw = () => {
      const width = element.width;
      const height = element.height;
      context.clearRect(0, 0, width, height);
      if (active && analyser) analyser.getByteFrequencyData(data);
      const count = 49;
      const step = width / count;
      for (let i = 0; i < count; i++) {
        const signal =
          active && !reduced.matches
            ? (data[Math.floor((i / count) * data.length)] || 0) / 255
            : 0;
        const envelope = Math.sin(((i + 1) / (count + 1)) * Math.PI);
        const bar = Math.max(
          5,
          10 * envelope + signal * height * 0.85 * envelope,
        );
        context.fillStyle = active ? "#33836c" : "#a7b5ac";
        context.beginPath();
        context.roundRect(
          i * step + 2,
          (height - bar) / 2,
          Math.max(2, step - 5),
          bar,
          4,
        );
        context.fill();
      }
      if (active && !reduced.matches) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser, active]);
  return (
    <canvas
      ref={canvas}
      className="audio-waveform"
      width="660"
      height="220"
      aria-hidden="true"
    />
  );
}

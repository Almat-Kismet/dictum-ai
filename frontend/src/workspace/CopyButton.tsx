import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import type { ReportSection } from "./demo";
import { recordingApi } from "../recording/api";
import { useParams } from "react-router-dom";
import { copyReport } from "./report";
import type { OutputOptions } from "./report";

export function CopyButton({
  sections,
  options,
  all = false,
}: {
  sections: ReportSection[];
  options: OutputOptions;
  all?: boolean;
}) {
  const { id } = useParams();
  const [state, setState] = useState<
    "idle" | "busy" | "copied" | "text" | "error"
  >("idle");
  useEffect(() => {
    if (state === "idle" || state === "busy") return;
    const id = window.setTimeout(() => setState("idle"), 4000);
    return () => window.clearTimeout(id);
  }, [state]);
  return (
    <div className={`copy-control ${all ? "copy-control-all" : ""}`}>
      <button
        className={all ? "button button-primary" : "section-copy"}
        disabled={state === "busy"}
        aria-label={
          all
            ? "Копировать все секции"
            : `Копировать раздел «${sections[0].title || "Протокол"}»`
        }
        onClick={() => {
          setState("busy");
          void copyReport(sections, options).then(
            (format) => {
              void recordingApi.audit("text_copied", id);
              setState(
                format === "text" && options.headings && options.bold
                  ? "text"
                  : "copied",
              );
            },
            () => setState("error"),
          );
        }}
      >
        <Icon
          name={state === "copied" || state === "text" ? "check" : "copy"}
        />
        {state === "copied" || state === "text"
          ? "Скопировано"
          : state === "busy"
            ? "Копируем…"
            : all
              ? "Копировать всё"
              : "Копировать"}
      </button>
      <span
        className={`copy-feedback ${state === "error" ? "copy-feedback-error" : ""}`}
        role="status"
      >
        {state === "error"
          ? "Не удалось скопировать. Разрешите доступ к буферу или выделите текст вручную."
          : state === "text"
            ? "Скопировано без жирного оформления."
            : state === "copied"
              ? "Текст в буфере обмена."
              : ""}
      </span>
    </div>
  );
}

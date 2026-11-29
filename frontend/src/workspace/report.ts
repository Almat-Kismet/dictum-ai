import type { ReportSection } from "./demo";

export interface OutputOptions {
  headings: boolean;
  bold: boolean;
  separate: boolean;
}

export const defaultOutputOptions: OutputOptions = {
  headings: true,
  bold: true,
  separate: false,
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );
}

export function formatReport(
  sections: ReportSection[],
  options: OutputOptions,
) {
  const text = sections
    .map(
      (section) =>
        `${options.headings && section.title ? `${section.title}\n` : ""}${section.text}`,
    )
    .join("\n\n");
  const html = sections
    .map((section) => {
      const title =
        options.headings && section.title
          ? options.bold
            ? `<strong>${escapeHtml(section.title)}</strong><br>`
            : `${escapeHtml(section.title)}<br>`
          : "";
      return `<p>${title}${escapeHtml(section.text).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
  return { text, html };
}

export async function copyReport(
  sections: ReportSection[],
  options: OutputOptions,
): Promise<"rich" | "text"> {
  const { text, html } = formatReport(sections, options);
  if (!navigator.clipboard) throw new Error("Clipboard is unavailable");
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return "rich";
    } catch {
      // Some browsers permit plain text only. Report that fallback to the user.
    }
  }
  await navigator.clipboard.writeText(text);
  return "text";
}

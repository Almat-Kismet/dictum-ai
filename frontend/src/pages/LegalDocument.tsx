import { useEffect } from "react";
import { Brand } from "../components/Icon";
import type { LegalDocument } from "../legal/documents";

export function LegalDocumentPage({
  document: legalDocument,
}: {
  document: LegalDocument;
}) {
  const { title, text } = legalDocument;
  const [heading, ...lines] = text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());

  useEffect(() => {
    document.title = `${title} · Dictum AI`;
    window.scrollTo(0, 0);
  }, [title]);

  return (
    <div className="auth-layout">
      <header className="auth-header">
        <Brand />
      </header>
      <main className="legal-page">
        <article>
          <h1>{heading}</h1>
          {lines.map((line, index) =>
            /^\d+\.\s/.test(line) ? (
              <h2 key={index}>{line}</h2>
            ) : (
              <p key={index}>{line}</p>
            ),
          )}
        </article>
      </main>
    </div>
  );
}

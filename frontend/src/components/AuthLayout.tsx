import type { ReactNode } from "react";
import { Brand } from "./Icon";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-layout">
      <header className="auth-header">
        <Brand />
      </header>
      <main className="form-panel">
        <div className="form-content">{children}</div>
      </main>
      <footer className="form-footer">
        © {new Date().getFullYear()} Dictum AI
      </footer>
    </div>
  );
}

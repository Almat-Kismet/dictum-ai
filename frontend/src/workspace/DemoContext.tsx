import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { demoTemplates } from "./demo";
import type { Template } from "./demo";

interface DemoState {
  templates: Template[];
  saveTemplate: (template: Template) => void;
}

const DemoContext = createContext<DemoState | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [templates, setTemplates] = useState(demoTemplates);
  const saveTemplate = (template: Template) => {
    setTemplates((current) => [
      template,
      ...current.filter((item) => item.id !== template.id),
    ]);
  };
  return (
    <DemoContext.Provider value={{ templates, saveTemplate }}>
      {children}
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const value = useContext(DemoContext);
  if (!value) throw new Error("DemoProvider is missing");
  return value;
}

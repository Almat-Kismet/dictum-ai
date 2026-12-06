import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { templatesApi } from "./api";
import type { Template, TemplateInput } from "./api";

interface TemplateState {
  templates: Template[];
  loading: boolean;
  error: string;
  reload: () => void;
  saveTemplate: (input: TemplateInput, id?: string) => Promise<void>;
  deleteTemplate: (id: string) => Promise<void>;
}

const TemplateContext = createContext<TemplateState | null>(null);

export function TemplateProvider({ children }: { children: ReactNode }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(false);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void templatesApi.list(controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) {
          setTemplates(items);
          setLoading(false);
        }
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Не удалось загрузить шаблоны.",
          );
          setLoading(false);
        }
      },
    );
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, [attempt]);

  const saveTemplate = async (input: TemplateInput, id?: string) => {
    const saved = await templatesApi.save(input, id);
    if (mounted.current) {
      setTemplates((current) => [
        saved,
        ...current.filter((item) => item.id !== saved.id),
      ]);
    }
  };

  const deleteTemplate = async (id: string) => {
    await templatesApi.remove(id);
    if (mounted.current)
      setTemplates((current) => current.filter((item) => item.id !== id));
  };

  return (
    <TemplateContext.Provider
      value={{
        templates,
        loading,
        error,
        reload,
        saveTemplate,
        deleteTemplate,
      }}
    >
      {children}
    </TemplateContext.Provider>
  );
}

export function useTemplates() {
  const value = useContext(TemplateContext);
  if (!value) throw new Error("TemplateProvider is missing");
  return value;
}

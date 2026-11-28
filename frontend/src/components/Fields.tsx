import { useState } from "react";
import type { InputHTMLAttributes } from "react";
import { Icon } from "./Icon";

export function PasswordField({
  label,
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-wrap">
        <input {...props} id={id} type={visible ? "text" : "password"} />
        <button
          type="button"
          className="reveal-password"
          aria-label={
            visible
              ? `Скрыть: ${label.toLowerCase()}`
              : `Показать: ${label.toLowerCase()}`
          }
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          <Icon name={visible ? "eye-off" : "eye"} />
        </button>
      </div>
    </div>
  );
}
export function FormError({ message }: { message: string }) {
  return message ? (
    <div className="form-error" role="alert">
      {message}
    </div>
  ) : null;
}
export function SubmitButton({
  busy,
  children,
}: {
  busy: boolean;
  children: React.ReactNode;
}) {
  return (
    <button className="primary-button" type="submit" disabled={busy}>
      {busy ? (
        <>
          <span className="spinner" /> Подождите…
        </>
      ) : (
        <>
          {children}
          <Icon name="arrow" />
        </>
      )}
    </button>
  );
}

import { useState } from "react";
import { api, ApiError } from "../auth/api";
import { Icon } from "../components/Icon";
import { FormError, PasswordField, SubmitButton } from "../components/Fields";
import { useAction } from "../hooks/useAction";

export function ChangePassword({
  onComplete,
  onLogout,
  onExpired,
}: {
  onComplete: () => Promise<void>;
  onLogout: () => Promise<void>;
  onExpired: () => void;
}) {
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const { busy, error, run } = useAction();
  const requirements = [
    {
      label: "От 8 до 72 символов",
      valid: newPassword.length >= 8 && newPassword.length <= 72,
    },
    {
      label: "Строчная и заглавная латинские буквы",
      valid: /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword),
    },
    { label: "Хотя бы одна цифра", valid: /\d/.test(newPassword) },
    { label: "Спецсимвол: @$!%*?&#", valid: /[@$!%*?&#]/.test(newPassword) },
  ];
  return (
    <>
      <span className="section-kicker">ПЕРВЫЙ ВХОД</span>
      <h2>Задайте новый пароль</h2>
      <p className="form-description">
        Сейчас у вас временный пароль. Замените его на собственный, чтобы
        продолжить работу.
      </p>
      <form
        aria-label="Смена временного пароля"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            if (
              !requirements.every((item) => item.valid) ||
              !/^[A-Za-z\d@$!%*?&#]+$/.test(newPassword)
            )
              throw new Error(
                "Проверьте требования к паролю. Используйте только латинские буквы, цифры и указанные спецсимволы.",
              );
            if (newPassword !== confirmation)
              throw new Error("Пароли не совпадают");
            if (oldPassword === newPassword)
              throw new Error("Новый пароль должен отличаться от текущего");
            try {
              await api.changePassword(oldPassword, newPassword);
              setOldPassword("");
              setNewPassword("");
              setConfirmation("");
              await onComplete();
            } catch (cause) {
              if (cause instanceof ApiError && cause.status === 401)
                onExpired();
              else throw cause;
            }
          });
        }}
      >
        <fieldset disabled={busy}>
          <PasswordField
            id="old-password"
            label="Текущий пароль"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            autoComplete="current-password"
            required
            autoFocus
            maxLength={256}
          />
          <PasswordField
            id="new-password"
            label="Новый пароль"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            aria-describedby="password-rules"
          />
          <ul className="password-rules" id="password-rules">
            {requirements.map((item) => (
              <li key={item.label} className={item.valid ? "valid" : ""}>
                <Icon name="check" />
                {item.label}
              </li>
            ))}
          </ul>
          <PasswordField
            id="confirm-password"
            label="Повторите новый пароль"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            autoComplete="new-password"
            required
            maxLength={72}
          />
        </fieldset>
        <FormError message={error} />
        <SubmitButton busy={busy}>Сохранить и продолжить</SubmitButton>
      </form>
      <button
        type="button"
        className="text-button password-logout"
        disabled={busy}
        onClick={() => void run(onLogout)}
      >
        Выйти из аккаунта
      </button>
    </>
  );
}

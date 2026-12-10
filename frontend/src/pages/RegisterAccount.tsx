import { useState } from "react";
import { api, ApiError } from "../auth/api";
import { FormError, PasswordField, SubmitButton } from "../components/Fields";
import { useAction } from "../hooks/useAction";
import { PageHeading } from "../workspace/components";

export function RegisterAccount({ onExpired }: { onExpired: () => void }) {
  const { busy, error, run } = useAction();
  const [created, setCreated] = useState(false);

  return (
    <div className="page-content settings-page">
      <PageHeading
        title="Регистрация аккаунтов"
        back="/settings"
        backLabel="Настройки"
      />
      <form
        className="account-registration-form"
        aria-label="Регистрация аккаунтов"
        aria-busy={busy}
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          void run(async () => {
            setCreated(false);
            const data = new FormData(form);
            const firstName = String(data.get("first_name") ?? "").trim();
            const lastName = String(data.get("last_name") ?? "").trim();
            if (!firstName || !lastName)
              throw new Error("Укажите имя и фамилию.");

            try {
              await api.registerAccount({
                email: String(data.get("email") ?? "").trim(),
                temporary_password: String(
                  data.get("temporary_password") ?? "",
                ),
                first_name: firstName,
                last_name: lastName,
              });
              form.reset();
              setCreated(true);
            } catch (cause) {
              if (cause instanceof ApiError && cause.status === 401)
                onExpired();
              else throw cause;
            }
          });
        }}
      >
        {created && (
          <div className="notice" role="status">
            Аккаунт создан. При первом входе пользователь сменит временный
            пароль.
          </div>
        )}
        <fieldset disabled={busy}>
          <div className="field">
            <label htmlFor="account-email">Email</label>
            <input id="account-email" name="email" type="email" required />
          </div>
          <PasswordField
            id="account-temporary-password"
            name="temporary_password"
            label="Временный пароль"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            aria-describedby="account-password-rules"
          />
          <p className="account-password-rules" id="account-password-rules">
            8–72 символа. Разрешены латинские буквы, цифры и спецсимволы
            @$!%*?&amp;#. Добавьте хотя бы одну строчную и заглавную букву,
            цифру и спецсимвол.
          </p>
          <div className="field">
            <label htmlFor="account-first-name">Имя</label>
            <input id="account-first-name" name="first_name" required />
          </div>
          <div className="field">
            <label htmlFor="account-last-name">Фамилия</label>
            <input id="account-last-name" name="last_name" required />
          </div>
        </fieldset>
        <FormError message={error} />
        <SubmitButton busy={busy}>Создать аккаунт</SubmitButton>
      </form>
    </div>
  );
}

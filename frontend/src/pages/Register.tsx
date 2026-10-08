import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { toUserMessage, useAuth } from "../auth/AuthContext.tsx";
import { Alert, Button, Card, GoldLink, Input } from "../components/ui.tsx";

export function RegisterPage() {
  const { user, isLoading, register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
    confirm?: string;
  }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isLoading && user) {
    return <Navigate to="/profile" replace />;
  }

  function validate(): boolean {
    const errors: typeof fieldErrors = {};
    if (name.trim().length === 0) {
      errors.name = "Введіть ваше імʼя.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "Введіть коректну електронну пошту.";
    }
    if (password.length < 6) {
      errors.password = "Пароль має містити щонайменше 6 символів.";
    }
    if (confirm !== password) {
      errors.confirm = "Паролі не збігаються.";
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setServerError(null);
    if (!validate()) return;
    setIsSubmitting(true);
    try {
      await register(name.trim(), email.trim(), password);
      navigate("/profile", { replace: true });
    } catch (err) {
      setServerError(toUserMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <Card title="Реєстрація">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Input
            label="Імʼя"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="Олена Шевченко"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fieldErrors.name}
          />
          <Input
            label="Електронна пошта"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="student@university.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
          />
          <Input
            label="Пароль"
            name="password"
            type="password"
            autoComplete="new-password"
            hint="Щонайменше 6 символів."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          <Input
            label="Підтвердження пароля"
            name="confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={fieldErrors.confirm}
          />
          {serverError ? <Alert tone="error">{serverError}</Alert> : null}
          <Button type="submit" loading={isSubmitting}>
            Зареєструватися
          </Button>
          <p className="text-center text-sm text-ivory-500">
            Уже маєте обліковий запис? <GoldLink to="/login">Увійдіть</GoldLink>
          </p>
        </form>
      </Card>
    </div>
  );
}

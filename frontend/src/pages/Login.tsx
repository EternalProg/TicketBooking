import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../lib/api.ts";
import { toUserMessage, useAuth } from "../auth/AuthContext.tsx";
import { Alert, Button, Card, GoldLink, Input } from "../components/ui.tsx";

export function LoginPage() {
  const { user, isLoading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/profile";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isLoading && user) {
    return <Navigate to={from} replace />;
  }

  function validate(): boolean {
    const errors: { email?: string; password?: string } = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "Введіть коректну електронну пошту.";
    }
    if (password.length === 0) {
      errors.password = "Введіть пароль.";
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
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "UNAUTHORIZED") {
        setServerError("Невірна електронна пошта або пароль.");
      } else {
        setServerError(toUserMessage(err));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <Card title="Вхід до облікового запису">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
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
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          {serverError ? <Alert tone="error">{serverError}</Alert> : null}
          <Button type="submit" loading={isSubmitting}>
            Увійти
          </Button>
          <p className="text-center text-sm text-ivory-500">
            Немає облікового запису? <GoldLink to="/register">Зареєструйтеся</GoldLink>
          </p>
        </form>
      </Card>
    </div>
  );
}

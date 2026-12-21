import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import { toUserMessage } from "../auth/AuthContext.tsx";
import type { Profile } from "../auth/AuthContext.tsx";
import { Alert, Button, Card, EmptyState, Spinner } from "../components/ui.tsx";

function roleLabel(role: Profile["role"]): string {
  if (role === "ADMIN") return "Адміністратор";
  if (role === "ORGANIZER") return "Організатор";
  return "Користувач";
}

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.get<Profile>("/api/auth/me");
      setProfile(data);
    } catch (err) {
      setError(toUserMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Profile>("/api/auth/me")
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(toUserMessage(err));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <Alert tone="error">{error}</Alert>
        <Button variant="ghost" onClick={() => void load()}>
          Спробувати знову
        </Button>
      </div>
    );
  }

  if (!profile) {
    return (
      <EmptyState
        title="Профіль не знайдено"
        description="Не вдалося завантажити дані профілю."
        action={
          <Button variant="ghost" onClick={() => void load()}>
            Спробувати знову
          </Button>
        }
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <Card title="Особистий кабінет">
        <dl className="flex flex-col gap-4 text-sm">
          <div>
            <dt className="text-ivory-500">Імʼя</dt>
            <dd className="mt-1 font-display text-lg text-ivory-100">{profile.name}</dd>
          </div>
          <div>
            <dt className="text-ivory-500">Електронна пошта</dt>
            <dd className="mt-1 text-ivory-100">{profile.email}</dd>
          </div>
          <div>
            <dt className="text-ivory-500">Роль</dt>
            <dd className="mt-1 text-ivory-100">{roleLabel(profile.role)}</dd>
          </div>
          <div>
            <dt className="text-ivory-500">Дата реєстрації</dt>
            <dd className="mt-1 text-ivory-100">
              {new Date(profile.createdAt).toLocaleDateString("uk-UA", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}

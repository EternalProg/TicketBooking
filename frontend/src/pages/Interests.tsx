import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toUserMessage } from "../auth/AuthContext.tsx";
import {
  Alert,
  Button,
  GoldLink,
  Input,
  Skeleton,
} from "../components/ui.tsx";
import { listCategories } from "../lib/events.ts";
import type { Category } from "../lib/events.ts";
import {
  getInterests,
  setInterests,
  updatePreferences,
} from "../lib/recommendations.ts";

const KEYWORDS_MAX_LENGTH = 500;

export function InterestsPage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [keywords, setKeywords] = useState("");
  const [savedKeywords, setSavedKeywords] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listCategories(), getInterests()])
      .then(([cats, interests]) => {
        if (cancelled) return;
        setCategories(cats);
        setChecked(interests.categoryIds);
        setKeywords(interests.keywords ?? "");
        setSavedKeywords(interests.keywords);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(toUserMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  function toggleCategory(id: string): void {
    setChecked((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = keywords.trim();
    if (trimmed.length > KEYWORDS_MAX_LENGTH) {
      setFormError(
        `Ключові слова мають містити не більше ${KEYWORDS_MAX_LENGTH} символів.`,
      );
      setSuccess(false);
      return;
    }
    setSaving(true);
    setFormError(null);
    setSuccess(false);
    try {
      const interests = await setInterests(checked);
      // PUT replaces the category set and returns the fresh interests
      // ({ categoryIds, keywords }) — PATCH preferences only when the
      // keywords actually changed to avoid needless writes.
      const nextKeywords = trimmed.length === 0 ? null : trimmed;
      if (nextKeywords !== savedKeywords) {
        const prefs = await updatePreferences(trimmed);
        setSavedKeywords(prefs.keywords);
        setKeywords(prefs.keywords ?? "");
      }
      setChecked(interests.categoryIds);
      setSuccess(true);
    } catch (err: unknown) {
      setFormError(toUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function handleRetry(): void {
    setLoadError(null);
    setCategories(null);
    setRetryCount((c) => c + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Мої інтереси</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Оберіть категорії та ключові слова — персоналізовані рекомендації
          одразу врахують ваш вибір.
        </p>
      </div>

      {categories === null && loadError === null ? (
        <div className="flex flex-col gap-4" aria-label="Завантаження інтересів">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : loadError !== null ? (
        <div className="flex flex-col gap-4">
          <Alert tone="error">{loadError}</Alert>
          <div>
            <Button type="button" variant="ghost" onClick={handleRetry}>
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-6">
          <fieldset>
            <legend className="mb-3 text-sm font-medium text-ivory-300">
              Категорії подій
            </legend>
            {categories !== null && categories.length === 0 ? (
              <p className="text-sm text-ivory-500">
                Категорії поки що відсутні. Спробуйте пізніше.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {categories?.map((category) => (
                  <label
                    key={category.id}
                    className="flex cursor-pointer items-center gap-3 rounded-md border border-charcoal-700 bg-charcoal-900 px-3 py-2.5 text-sm text-ivory-100 transition-colors hover:border-gold-600"
                  >
                    <input
                      type="checkbox"
                      checked={checked.includes(category.id)}
                      onChange={() => toggleCategory(category.id)}
                      className="h-4 w-4 accent-gold-500"
                    />
                    {category.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <Input
            label="Ключові слова вподобань"
            name="keywords"
            value={keywords}
            maxLength={KEYWORDS_MAX_LENGTH + 1}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder="Наприклад: джаз, театр, майстер-класи"
            hint={`Необовʼязково. До ${KEYWORDS_MAX_LENGTH} символів; порожнє поле очищає вподобання.`}
          />

          {formError !== null ? <Alert tone="error">{formError}</Alert> : null}
          {success ? (
            <div
              role="status"
              className="rounded-md border border-emerald-800 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200"
            >
              Інтереси збережено. Рекомендації вже враховують ваші вподобання.{" "}
              <GoldLink to="/recommendations">
                Переглянути рекомендації
              </GoldLink>
            </div>
          ) : null}

          <div>
            <Button type="submit" loading={saving}>
              Зберегти інтереси
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

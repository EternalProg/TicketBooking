import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toUserMessage } from "../../auth/AuthContext.tsx";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Skeleton,
} from "../../components/ui.tsx";
import { listCategories } from "../../lib/events.ts";
import type { Category } from "../../lib/events.ts";
import {
  createCategory,
  toAdminCategoryMessage,
  updateCategory,
} from "../../lib/admin.ts";

const NAME_MAX_LENGTH = 100;
const SLUG_MAX_LENGTH = 60;
const SLUG_RE = /^[a-z0-9-]+$/;

function validateName(name: string): string | null {
  if (name.trim() === "") return "Вкажіть назву категорії.";
  if (name.trim().length > NAME_MAX_LENGTH) {
    return `Назва має містити не більше ${NAME_MAX_LENGTH} символів.`;
  }
  return null;
}

function validateSlug(slug: string): string | null {
  if (slug.trim() === "") return "Вкажіть slug категорії.";
  if (slug.trim().length > SLUG_MAX_LENGTH) {
    return `Slug має містити не більше ${SLUG_MAX_LENGTH} символів.`;
  }
  if (!SLUG_RE.test(slug.trim())) {
    return "Slug може містити лише малі латинські літери, цифри та дефіс.";
  }
  return null;
}

export function AdminCategoriesPage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [createErrors, setCreateErrors] = useState<{ name?: string; slug?: string }>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<{ key: string; message: string } | null>(null);
  const [rowPending, setRowPending] = useState(false);
  const [rowError, setRowError] = useState<{ key: string; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((list) => {
        if (!cancelled) {
          setCategories(list);
          setLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setCategories(null);
          setLoadError(toUserMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  function reload(): void {
    setCategories(null);
    setRetryCount((c) => c + 1);
  }

  async function handleCreate(e: FormEvent): Promise<void> {
    e.preventDefault();
    const errors: { name?: string; slug?: string } = {};
    const nameError = validateName(name);
    if (nameError !== null) errors.name = nameError;
    const slugError = validateSlug(slug);
    if (slugError !== null) errors.slug = slugError;
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setCreating(true);
    setCreateError(null);
    setNotice(null);
    try {
      const created = await createCategory({ name: name.trim(), slug: slug.trim() });
      setNotice(`Категорію «${created.name}» створено.`);
      setName("");
      setSlug("");
      reload();
    } catch (err: unknown) {
      setCreateError(toAdminCategoryMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleRename(category: Category): Promise<void> {
    const error = validateName(renameValue);
    if (error !== null) {
      setRenameError({ key: category.id, message: error });
      return;
    }
    setRowPending(true);
    setRenameError(null);
    setRowError(null);
    setNotice(null);
    try {
      const updated = await updateCategory(category.id, { name: renameValue.trim() });
      setNotice(`Категорію перейменовано на «${updated.name}».`);
      setRenamingId(null);
      reload();
    } catch (err: unknown) {
      setRenameError({ key: category.id, message: toAdminCategoryMessage(err) });
    } finally {
      setRowPending(false);
    }
  }

  async function handleToggleActive(category: Category): Promise<void> {
    setRowPending(true);
    setRowError(null);
    setNotice(null);
    try {
      const updated = await updateCategory(category.id, { isActive: !category.isActive });
      setNotice(
        updated.isActive
          ? `Категорію «${updated.name}» активовано.`
          : `Категорію «${updated.name}» деактивовано. Вона зникне з публічних фільтрів.`,
      );
      reload();
    } catch (err: unknown) {
      setRowError({ key: category.id, message: toAdminCategoryMessage(err) });
    } finally {
      setRowPending(false);
    }
  }

  const isLoading = categories === null && loadError === null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Довідник категорій</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Створення, перейменування та деактивація категорій. Видалення немає:
          категорія, що використовується подіями чи вподобаннями, лише
          деактивується.
        </p>
      </div>

      <Card title="Нова категорія">
        <form onSubmit={(e) => void handleCreate(e)} className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="Назва"
              name="name"
              value={name}
              maxLength={NAME_MAX_LENGTH + 1}
              onChange={(e) => setName(e.target.value)}
              placeholder="Наприклад: Концерти"
              error={createErrors.name}
            />
            <Input
              label="Slug"
              name="slug"
              value={slug}
              maxLength={SLUG_MAX_LENGTH + 1}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="napryklad: concerts"
              hint="Малі латинські літери, цифри та дефіс. Після створення не змінюється."
              error={createErrors.slug}
            />
          </div>
          {createError !== null ? <Alert tone="error">{createError}</Alert> : null}
          <div>
            <Button type="submit" loading={creating}>
              Створити категорію
            </Button>
          </div>
        </form>
      </Card>

      {notice !== null ? (
        <div
          role="status"
          className="rounded-md border border-emerald-800 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200"
        >
          {notice}
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-3" aria-label="Завантаження категорій">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : loadError !== null ? (
        <div className="flex flex-col gap-3">
          <Alert tone="error">{loadError}</Alert>
          <div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setLoadError(null);
                setCategories(null);
                setRetryCount((c) => c + 1);
              }}
            >
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : categories !== null && categories.length === 0 ? (
        <EmptyState
          title="Категорій поки що немає"
          description="Створіть першу категорію формою вище."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-charcoal-700">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-charcoal-700 bg-charcoal-900 text-ivory-500">
                <th scope="col" className="px-4 py-3 font-medium">Назва</th>
                <th scope="col" className="px-4 py-3 font-medium">Slug</th>
                <th scope="col" className="px-4 py-3 font-medium">Стан</th>
                <th scope="col" className="px-4 py-3 font-medium">Дії</th>
              </tr>
            </thead>
            <tbody>
              {(categories ?? []).map((category) => (
                <tr key={category.id} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                  <td className="px-4 py-3 font-medium text-ivory-100">
                    {renamingId === category.id ? (
                      <span className="flex flex-col gap-2">
                        <input
                          aria-label="Нова назва категорії"
                          value={renameValue}
                          maxLength={NAME_MAX_LENGTH + 1}
                          onChange={(e) => setRenameValue(e.target.value)}
                          className="rounded-md border border-charcoal-600 bg-charcoal-800 px-3 py-2 text-sm text-ivory-100 focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-700"
                        />
                        {renameError !== null && renameError.key === category.id ? (
                          <span role="alert" className="text-xs text-red-400">
                            {renameError.message}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      category.name
                    )}
                  </td>
                  <td className="px-4 py-3 text-ivory-300">{category.slug}</td>
                  <td className="px-4 py-3">
                    {category.isActive ? (
                      <Badge tone="success">Активна</Badge>
                    ) : (
                      <Badge tone="muted">Неактивна</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      {renamingId === category.id ? (
                        <>
                          <Button
                            type="button"
                            loading={rowPending}
                            onClick={() => void handleRename(category)}
                          >
                            Зберегти
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={rowPending}
                            onClick={() => {
                              setRenamingId(null);
                              setRenameError(null);
                            }}
                          >
                            Скасувати
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setRenamingId(category.id);
                            setRenameValue(category.name);
                            setRenameError(null);
                          }}
                        >
                          Перейменувати
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant={category.isActive ? "danger" : "ghost"}
                        disabled={rowPending}
                        onClick={() => void handleToggleActive(category)}
                      >
                        {category.isActive ? "Деактивувати" : "Активувати"}
                      </Button>
                    </div>
                    {rowError !== null && rowError.key === category.id ? (
                      <div className="mt-2">
                        <Alert tone="error">{rowError.message}</Alert>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

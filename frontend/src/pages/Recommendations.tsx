import { useEffect, useState } from "react";
import { toUserMessage } from "../auth/AuthContext.tsx";
import { EventCard } from "../components/EventCard.tsx";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  GoldLink,
  Select,
  Skeleton,
} from "../components/ui.tsx";
import { getRecommendations } from "../lib/recommendations.ts";
import type {
  RecommendationItem,
  RecommendationStrategy,
  RecommendationStrategyQuery,
} from "../lib/recommendations.ts";

const RECOMMENDATIONS_LIMIT = 6;

const STRATEGY_OPTIONS: Array<{ value: RecommendationStrategyQuery; label: string }> = [
  { value: "auto", label: "Авто" },
  { value: "personalized", label: "Персоналізовані" },
  { value: "popularity", label: "Популярні" },
  { value: "upcoming", label: "Найближчі" },
];

const STRATEGY_LABELS: Record<RecommendationStrategy, string> = {
  personalized: "Персоналізовані",
  popularity: "Популярне",
  upcoming: "Найближчі",
};

/**
 * Score is a 0..1 weighted sum (weights total 1.0 —
 * `src/domain/recommendation.ts:5-12`), so it renders as a percent.
 */
function scorePercent(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score * 100)));
}

function RecommendationCard({ item }: { item: RecommendationItem }) {
  const percent = scorePercent(item.score);
  return (
    <article className="flex flex-col gap-3">
      <EventCard event={item.event} />
      <div className="flex flex-wrap items-center gap-2 px-1">
        <Badge tone="gold">Відповідність: {percent}%</Badge>
        {item.reasons.map((reason) => (
          <Badge key={reason} tone="muted">
            {reason}
          </Badge>
        ))}
      </div>
    </article>
  );
}

export function RecommendationsPage() {
  const [strategy, setStrategy] = useState<RecommendationStrategyQuery>("auto");
  const [items, setItems] = useState<RecommendationItem[] | null>(null);
  const [resolved, setResolved] = useState<RecommendationStrategy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getRecommendations({ limit: RECOMMENDATIONS_LIMIT, strategy })
      .then((result) => {
        if (cancelled) return;
        setItems(result.data);
        setResolved(result.strategy);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setItems(null);
        setResolved(null);
        setError(toUserMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [strategy, retryCount]);

  function handleRetry(): void {
    setError(null);
    setItems(null);
    setResolved(null);
    setRetryCount((c) => c + 1);
  }

  // Honest cold-start hint: the backend resolves `auto` → `popularity` only
  // when the user has neither interests nor booking history
  // (`strategy.factory.ts:26`). Shown only for auto mode so an explicit
  // "Популярні" choice is never mislabelled as cold start.
  const showColdStart = strategy === "auto" && resolved === "popularity";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Рекомендації</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Події, підібрані саме для вас. Збережені інтереси змінюють
          персоналізовану добірку.
        </p>
      </div>

      <div className="max-w-xs">
        <Select
          label="Стратегія добірки"
          name="strategy"
          value={strategy}
          onChange={(e) => setStrategy(e.target.value as RecommendationStrategyQuery)}
          hint="«Авто» враховує ваші інтереси та історію відвідувань."
        >
          {STRATEGY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>

      {resolved !== null ? (
        <p className="text-sm text-ivory-500" aria-live="polite">
          Стратегія: <Badge tone="gold">{STRATEGY_LABELS[resolved]}</Badge>
        </p>
      ) : null}

      {showColdStart ? (
        <Alert tone="info">
          Поки що ми мало знаємо про ваші вподобання, тому показуємо популярні
          події.{" "}
          <GoldLink to="/interests">Оберіть інтереси</GoldLink> — і добірка
          стане персоналізованою.
        </Alert>
      ) : null}

      {items === null && error === null ? (
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-label="Завантаження рекомендацій"
        >
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : error !== null ? (
        <div className="flex flex-col gap-4">
          <Alert tone="error">{error}</Alert>
          <div>
            <Button type="button" variant="ghost" onClick={handleRetry}>
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : items !== null && items.length === 0 ? (
        <EmptyState
          title="Поки що немає рекомендацій"
          description="Спробуйте іншу стратегію або оберіть інтереси, щоб ми могли підібрати події."
          action={<GoldLink to="/interests">До інтересів</GoldLink>}
        />
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items?.map((item) => (
            <RecommendationCard key={item.event.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

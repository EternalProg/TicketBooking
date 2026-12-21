import { Link } from "react-router-dom";
import { Button, Card, GoldLink } from "../components/ui.tsx";
import { useAuth } from "../auth/AuthContext.tsx";

export function HomePage() {
  const { user } = useAuth();

  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-lg border border-charcoal-700 bg-charcoal-900 px-6 py-12 text-center md:py-16">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-gold-400">
          Публічні події
        </p>
        <h1 className="mx-auto max-w-2xl font-display text-4xl leading-tight md:text-5xl">
          Знайдіть подію, заради якої варто вийти з дому
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-ivory-300 md:text-base">
          TicketBooking — це сервіс бронювання квитків на концерти, лекції,
          спортивні змагання та інші публічні заходи. Створіть обліковий
          запис, щоб бронювати місця та отримувати персональні рекомендації.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          {user ? (
            <>
              <Link to="/profile">
                <Button>Перейти до кабінету</Button>
              </Link>
              <Link to="/events">
                <Button variant="ghost">Переглянути події</Button>
              </Link>
            </>
          ) : (
            <>
              <Link to="/register">
                <Button>Зареєструватися</Button>
              </Link>
              <Link to="/login">
                <Button variant="ghost">Увійти</Button>
              </Link>
            </>
          )}
        </div>
        {user ? null : (
          <p className="mt-4 text-sm text-ivory-500">
            <GoldLink to="/events">Переглянути афішу без реєстрації</GoldLink>
          </p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Афіша подій">
          <p className="text-sm leading-relaxed text-ivory-300">
            Концерти, лекції та змагання — обирайте подію до душі.
          </p>
          <p className="mt-3 text-sm">
            <GoldLink to="/events">Переглянути всі події</GoldLink>
          </p>
        </Card>
        <Card title="Бронювання">
          <p className="text-sm leading-relaxed text-ivory-300">
            Оберіть подію, забронюйте квитки та переглядайте свої бронювання.
          </p>
        </Card>
        <Card title="Рекомендації">
          <p className="text-sm leading-relaxed text-ivory-300">
            Збережіть інтереси та отримуйте добірки з поясненням кожної рекомендації.
          </p>
        </Card>
      </div>
    </div>
  );
}

import { useState } from "react";
import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.tsx";

function navClass({ isActive }: { isActive: boolean }): string {
  return `rounded-md px-3 py-2 text-sm font-medium transition-colors ${
    isActive
      ? "bg-charcoal-800 text-gold-300"
      : "text-ivory-300 hover:bg-charcoal-800 hover:text-ivory-100"
  }`;
}

export function Layout({ children }: { children: ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
      await navigate("/");
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-charcoal-950 text-ivory-100">
      <header className="border-b border-charcoal-700 bg-charcoal-900">
        <div className="relative mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-4">
          <Link to="/" className="font-display text-xl tracking-wide">
            UniTicket<span className="text-gold-400">Booking</span>
          </Link>

          <button
            type="button"
            className="rounded-md border border-charcoal-600 px-3 py-1.5 text-sm text-ivory-300 md:hidden"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Закрити меню" : "Відкрити меню"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? "Закрити" : "Меню"}
          </button>

          <nav
            aria-label="Головна навігація"
            className={`${
              menuOpen ? "flex" : "hidden"
            } absolute left-0 right-0 top-full z-10 flex-col gap-1 border-b border-charcoal-700 bg-charcoal-900 px-4 pb-4 md:static md:z-auto md:flex md:flex-row md:items-center md:gap-2 md:border-0 md:bg-transparent md:p-0`}
          >
            <NavLink to="/" className={navClass} onClick={() => setMenuOpen(false)}>
              Головна
            </NavLink>
            <NavLink
              to="/events"
              className={navClass}
              onClick={() => setMenuOpen(false)}
            >
              Події
            </NavLink>
            {isLoading ? null : user ? (
              <>
                <NavLink
                  to="/bookings"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  Мої бронювання
                </NavLink>
                <NavLink
                  to="/recommendations"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  Рекомендації
                </NavLink>
                <NavLink
                  to="/interests"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  Інтереси
                </NavLink>
                <NavLink
                  to="/profile"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  Кабінет
                </NavLink>
                {user.role === "USER" ? (
                  <NavLink
                    to="/organizer"
                    className={navClass}
                    onClick={() => setMenuOpen(false)}
                  >
                    Стати організатором
                  </NavLink>
                ) : null}
                {user.role === "ORGANIZER" || user.role === "ADMIN" ? (
                  <NavLink
                    to="/organizer/events"
                    className={navClass}
                    onClick={() => setMenuOpen(false)}
                  >
                    Мої події
                  </NavLink>
                ) : null}
                {user.role === "ORGANIZER" ? (
                  <NavLink
                    to="/organizer"
                    className={navClass}
                    onClick={() => setMenuOpen(false)}
                  >
                    Статус
                  </NavLink>
                ) : null}
                {user.role === "ADMIN" ? (
                  <>
                    <NavLink
                      to="/admin"
                      className={navClass}
                      onClick={() => setMenuOpen(false)}
                    >
                      Дашборд
                    </NavLink>
                    <NavLink
                      to="/admin/events"
                      className={navClass}
                      onClick={() => setMenuOpen(false)}
                    >
                      Події
                    </NavLink>
                    <NavLink
                      to="/admin/categories"
                      className={navClass}
                      onClick={() => setMenuOpen(false)}
                    >
                      Категорії
                    </NavLink>
                    <NavLink
                      to="/admin/requests"
                      className={navClass}
                      onClick={() => setMenuOpen(false)}
                    >
                      Заявки
                    </NavLink>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="rounded-md px-3 py-2 text-left text-sm font-medium text-ivory-300 transition-colors hover:bg-charcoal-800 hover:text-ivory-100 disabled:opacity-60 md:text-center"
                >
                  {isLoggingOut ? "Вихід…" : "Вийти"}
                </button>
              </>
            ) : (
              <>
                <NavLink
                  to="/login"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  Вхід
                </NavLink>
                <NavLink
                  to="/register"
                  className={navClass}
                  onClick={() => setMenuOpen(false)}
                >
                  Реєстрація
                </NavLink>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>

      <footer className="border-t border-charcoal-700 bg-charcoal-900">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-4 py-6 text-sm text-ivory-500 md:flex-row md:items-center md:justify-between">
          <p>UniTicketBooking — квитки на університетські події.</p>
          <p>Навчальний проєкт. Події та бронювання — скоро.</p>
        </div>
      </footer>
    </div>
  );
}

import { Link } from "react-router-dom";
import { Button } from "../components/ui.tsx";

export function NotFoundPage() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 py-16 text-center">
      <p className="font-display text-6xl text-gold-400">404</p>
      <h1 className="font-display text-2xl">Сторінку не знайдено</h1>
      <p className="text-sm text-ivory-300">
        Схоже, такої сторінки не існує або її було переміщено.
      </p>
      <Link to="/">
        <Button>На головну</Button>
      </Link>
    </div>
  );
}

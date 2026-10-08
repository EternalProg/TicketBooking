# UniTicketBooking — Frontend

Vite + React + TypeScript + Tailwind CSS (v4) + React Router. Ukrainian-first,
luxury-minimal UI shell with a working auth flow (register / login / logout /
profile + route guards). Events, bookings and admin UI arrive in later phases.

## Вимоги

- Node.js 22+, npm
- Запущений backend API (за замовчуванням `http://localhost:3000`)

## Розробка

```bash
cp .env.example .env   # при потребі змініть VITE_API_URL
npm install
npm run dev            # http://localhost:5173
```

## Перевірки

```bash
npm run build      # tsc + production build
npm run typecheck  # лише перевірка типів
npm run lint       # oxlint
```

## Змінна середовища

| Змінна         | Значення за замовчуванням   |
|----------------|-----------------------------|
| `VITE_API_URL` | `http://localhost:3000`     |

> **Важливо:** `VITE_API_URL` «запікається» в бандл під час збірки.
> Після зміни значення потрібно перезібрати образ/застосунок
> (`npm run build` або `docker compose build frontend`).

## Docker

```bash
docker compose build frontend
docker compose up frontend      # UI на http://localhost:5173
```

Багатостадійна збірка: `node:22-alpine` (build) → `nginx:alpine` (serve, порт
5173, SPA-fallback через `try_files`). API-проксі в nginx немає — браузер
звертається до `VITE_API_URL` напряму (CORS на backend уже дозволяє
`http://localhost:5173`).

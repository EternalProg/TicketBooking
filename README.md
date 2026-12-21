# TicketBooking — квитки на публічні події з персональними рекомендаціями

Вебсистема керування публічними подіями та бронювання квитків:
організатори створюють власні події, адміністратори переглядають звіти, відвідувачі шукають події,
бронюють квитки та отримують пояснювані персональні рекомендації.

## Зміст

1. [Проблема і предметна область](#проблема-і-предметна-область)
2. [Користувачі](#користувачі)
3. [Функціональні вимоги](#функціональні-вимоги)
4. [Нефункціональні вимоги](#нефункціональні-вимоги)
5. [Архітектура](#архітектура)
6. [API та коди помилок](#api-та-коди-помилок)
7. [Рекомендаційна система](#рекомендаційна-система)
8. [Патерни проєктування](#патерни-проєктування)
9. [UML](#uml)
10. [Локальний запуск](#локальний-запуск)
11. [Docker](#docker)
12. [Змінні оточення](#змінні-оточення)
13. [Тести](#тести)
14. [Обмеження та подальша робота](#обмеження-та-подальша-робота)
15. [Поза межами проєкту](#поза-межами-проєкту)
16. [English summary](#english-summary)

## Проблема і предметна область

Організаторам публічних подій (концерти, театр, виставки, лекції, конференції,
спорт, кіно, фестивалі, мітапи) потрібен єдиний облік квитків і попиту, а
відвідувачам — один каталог замість десятка афіш і чесне бронювання без
перепродажу місць. Система закриває обидва боки: адмін створює події, керує
довідником категорій і бачить звіти із заповнюваністю; гість шукає події за
текстом, категорією, датою, ціною й наявністю; зареєстрований користувач
бронює, скасовує, зберігає інтереси й отримує ранжовані рекомендації з
українськими поясненнями.

Предметна область: публічні події, квитки (місткість/ціна), бронювання,
інтереси користувачів, звіти. Усе зберігається в MySQL через Prisma.

## Користувачі

| Роль | Можливості |
|------|------------|
| Гість | Перегляд і пошук опублікованих майбутніх подій, деталі події, реєстрація |
| Користувач (`USER`) | Інтереси та ключові слова, бронювання/скасування, історія бронювань, рекомендації, профіль, заявка на роль організатора (`/organizer`) |
| Організатор (`ORGANIZER`) | Створення/редагування/публікація/скасування власних подій (`/organizer/events`); призупинені події повертаються в чернетки редагуванням |
| Адміністратор (`ADMIN`) | Усі події, довідник категорій, звіти й статистика, розгляд заявок (`/admin/requests`), призупинення подій, відкликання ролі |

Роль у JWT фіксується під час видачі токена; сторінка `/organizer` після
схвалення сама оновлює токен через `POST /api/auth/refresh` (роль читається з
бази), тож `/organizer/events` відкривається без повторного входу. Потік заявки:
`POST /api/me/organizer-request` (USER, одна PENDING, 409
`ORGANIZER_REQUEST_EXISTS`) → `GET /api/me/organizer-request` (власний статус)
→ `PATCH /api/admin/organizer-requests/:id` (`approve|reject`, для відхилення
причина обовʼязкова — 400 `ORGANIZER_REQUEST_REASON_REQUIRED`) → схвалення
переводить у ORGANIZER; `POST /api/admin/organizers/:userId/demote` повертає в
USER і призупиняє активні події власника з причиною «Роль організатора
відкликано». Модерація подій: адмін зупиняє будь-яку нескасовану подію через
`POST /api/events/:id/suspend` (`{ reason }`); призупинені невидимі публічно й
не бронюються (409 `EVENT_SUSPENDED`); відновлює лише адмін
(`SUSPENDED → PUBLISHED|DRAFT|CANCELLED`), а редагування організатором
повертає її в `DRAFT` на повторну модерацію.

## Функціональні вимоги

| ID | Вимога | Де реалізовано |
|----|--------|----------------|
| FR-1 | Гість реєструється; користувач/адмін входить, оновлює сесію, виходить, бачить профіль | `src/modules/auth/*`, `frontend/src/pages/Login.tsx`, `Register.tsx`, `Profile.tsx` |
| FR-2 | Адмін створює, редагує, публікує, скасовує, призупиняє та видаляє придатні події; організатор — лише власні (чужа/платформна — 403 `EVENT_ORGANIZER_FORBIDDEN`) | `src/modules/events/*`, `frontend/src/pages/admin/Events.tsx`, `frontend/src/pages/organizer/Events.tsx` |
| FR-10 | Користувач подає заявку на роль організатора; адмін схвалює/відхиляє (причина обовʼязкова) або відкликає роль; призупинені події модеруються окремо | `src/modules/organizers/*`, `frontend/src/pages/BecomeOrganizer.tsx`, `frontend/src/pages/admin/Requests.tsx` |
| FR-3 | Усі бачать список опублікованих майбутніх подій і деталі події | `src/modules/events/*`, `frontend/src/pages/Events.tsx`, `EventDetail.tsx` |
| FR-4 | Пошук за текстом; фільтри за категорією, датами, ціною, наявністю; сортування за датою, ціною, популярністю, наявністю; пагінація | `src/modules/events/events.schema.ts`, `frontend/src/pages/Events.tsx` |
| FR-5 | Автентифікований користувач бронює доступну майбутню опубліковану подію один раз, у межах місткості | `src/modules/bookings/*`, `frontend/src/pages/EventDetail.tsx` |
| FR-6 | Користувач скасовує власне бронювання не пізніше ніж за 24 години до початку та бачить історію | `src/modules/bookings/*` (`BOOKING_CANCEL_WINDOW_CLOSED`), `frontend/src/pages/Bookings.tsx` |
| FR-7 | Адмін бачить наекранні звіти: підсумки, заповнюваність, популярні події/категорії, активність за місяцями, високий/низький попит (без CSV) | `src/modules/admin/*`, `frontend/src/pages/admin/Dashboard.tsx` |
| FR-8 | Користувач отримує ранжовані пояснювані рекомендації та керує інтересами | `src/modules/recommendations/*`, `src/domain/recommendation.ts`, `frontend/src/pages/Recommendations.tsx`, `Interests.tsx` |
| FR-9 | Адмін створює, перейменовує та деактивує категорії (деактивація замість видалення) | `src/modules/categories/*`, `frontend/src/pages/admin/Categories.tsx` |

## Нефункціональні вимоги

| ID | Вимога | Як досягнуто |
|----|--------|--------------|
| NFR-1 | Усе введення валідується; помилки послідовні й зрозумілі, українською (стабільний англійський `code` для клієнтів) | Zod-схеми в кожному модулі, `src/lib/http-errors.ts`, українські стани у `frontend/` |
| NFR-2 | Безпека: JWT + RBAC на рівні маршрутів, ізоляція даних користувача, безпечні локальні секрети за замовчуванням | `@fastify/jwt`, `src/middleware/authorize.ts`, blacklist у Redis, Helmet/CORS/rate-limit |
| NFR-3 | Продуктивність: звичайні list/detail — до 2 с на демоданих; гарячі читання кешуються | Redis-кеш списків/деталей/рекомендацій, інвалідація через спостерігача |
| NFR-4 | Персистентність: MySQL зберігає дані між перезапусками Docker; міграції повторювані | Іменований том `mysql_data`, `prisma migrate deploy` у команді старту API |
| NFR-5 | Українські desktop/mobile-розкладки; стани завантаження, порожнечі, валідації, помилки, повтору | Tailwind v4, примітиви `frontend/src/components/ui.tsx` |
| NFR-6 | Підтримуваність/тестованість: шарова архітектура, абстракція репозиторіїв, автотести бізнес-правил | `src/repositories/*`, `src/domain/*`, Vitest-набори (див. [Тести](#тести)) |

## Архітектура

```mermaid
flowchart LR
    Browser["Браузер (React SPA, nginx)"]
    API["Fastify API<br/>routes → controllers → services"]
    Domain["Domain<br/>booking-інваріанти, occupancy,<br/>demand bands, recommendation"]
    Repo["Repositories<br/>(єдине місце SQL/Prisma)"]
    DB[("MySQL 8")]
    Cache[("Redis 7")]
    Observer["BookingObserver<br/>інвалідація кешу"]

    Browser --> API
    API --> Domain
    API --> Repo
    Repo --> DB
    API --> Cache
    Domain --> Observer
    Observer --> Cache
```

Шари:

- **Презентація** — `frontend/` (React 19 + TypeScript + Tailwind v4 + React Router).
  Тонкий типізований клієнт (`lib/api.ts`, `lib/events.ts`, `lib/bookings.ts`,
  `lib/recommendations.ts`, `lib/admin.ts`), сторінки зі станами, жодної
  бізнес-логіки цін/місткості.
- **Маршрути/контролери** — `src/modules/*/ *.routes.ts` (схеми, RBAC),
  `*.controller.ts` (парсинг, коди відповідей). SQL тут заборонено.
- **Сервіси/домен** — `src/modules/*/ *.service.ts` + чисті функції
  `src/domain/*` (бронювання, звіти, рекомендації). Детерміновані й покриті
  юніт-тестами.
- **Дані** — `src/repositories/*` (єдиний шар доступу до Prisma/MySQL),
  `prisma/schema.prisma` (User, Category, Event, UserInterest, Booking,
  OrganizerRequest; енуми Role `USER|ORGANIZER|ADMIN`, EventStatus
  `DRAFT|PUBLISHED|CANCELLED|SUSPENDED`, BookingStatus, OrganizerRequestStatus).

Життєвий цикл події: `DRAFT → PUBLISHED|CANCELLED|SUSPENDED`,
`PUBLISHED → CANCELLED|SUSPENDED`, `SUSPENDED → PUBLISHED|DRAFT|CANCELLED`
(`src/modules/events/events.service.ts:12-17`). Чернетки й призупинені
невидимі публічно; скасовані/минулі/призупинені не бронюються. Видалення
події з бронюваннями — контрольований `409 EVENT_HAS_BOOKINGS`. Категорія,
повʼязана з подіями чи інтересами, не видаляється (`409 CATEGORY_IN_USE`) —
лише деактивується.

## API та коди помилок

База: `http://localhost:3000`. Жива довідка: `/docs` (Swagger).
Помилки — `{ statusCode, code?, error, message }`; `code` стабільний для
доменних відмов, для решти клієнт виводить код зі статусу.

| Метод і шлях | Доступ | Призначення |
|--------------|--------|-------------|
| `GET /health` | усі | проба інфраструктури (без Swagger) |
| `POST /api/auth/register` | гість | реєстрація (201 — лише користувач, далі автологін) |
| `POST /api/auth/login` | усі | `{ accessToken, refreshToken, user }` |
| `POST /api/auth/refresh` | токен | `{ refreshToken }` → `{ accessToken }` без ротації |
| `POST /api/auth/logout` | користувач | відкликання access-токена (blacklist) |
| `GET /api/auth/me` | користувач | профіль |
| `GET /api/events` | усі | список: `page/limit/category/search/dateFrom/dateTo/status/minPrice/maxPrice/availability/sort/order`; публічно — лише майбутні опубліковані; ORGANIZER — лише власні в усіх статусах (`?status=` — у межах власних) |
| `GET /api/events/:id` | усі | деталі (неопубліковані — адмін і власник-організатор) |
| `POST /api/events` | ADMIN, ORGANIZER | створення (201; організатор — власні, `organizerId=self`) |
| `PUT /api/events/:id` | ADMIN, ORGANIZER | поля, категорія або статус життєвого циклу (200; організатор — лише власні; явний перехід із SUSPENDED — лише адмін) |
| `POST /api/events/:id/suspend` | ADMIN | призупинення з `{ reason }` (200; приховує з публічного списку) |
| `DELETE /api/events/:id` | ADMIN, ORGANIZER | видалення (200 `{ message }`; 409 якщо є бронювання; організатор — лише власні) |
| `POST /api/me/organizer-request` | USER | заявка на роль організатора (201 `{ message? }`) |
| `GET /api/me/organizer-request` | користувач | власний статус заявки (404 якщо не подавав) |
| `GET /api/admin/organizer-requests` | ADMIN | список заявок (`?page&limit&status`) з користувачем і пагінацією |
| `PATCH /api/admin/organizer-requests/:id` | ADMIN | `{ decision: approve\|reject, reason? }` (схвалення → ORGANIZER; клієнт оновлює токен через refresh) |
| `POST /api/admin/organizers/:userId/demote` | ADMIN | відкликання ролі → USER (200 `{ userId, role, suspendedEvents }`) |
| `GET /api/categories` | усі | публічно — лише активні; адмін бачить усі |
| `POST /api/categories` | ADMIN | створення (slug незмінний, 201) |
| `PATCH /api/categories/:id` | ADMIN | перейменування / активація-деактивація |
| `DELETE /api/categories/:id` | ADMIN | видалення; 409 якщо категорія повʼязана з подіями/інтересами |
| `POST /api/bookings` | користувач | `{ eventId, quantity }` → 201 |
| `GET /api/bookings` | користувач | власні бронювання (`page/limit`) |
| `GET /api/bookings/:id` | користувач | власне бронювання |
| `PATCH /api/bookings/:id/cancel` | користувач | скасування (200 `{ id, status }`; 409 у межах 24 год) |
| `GET /api/recommendations` | користувач | `?limit (1–20)&strategy=auto\|personalized\|popularity\|upcoming` → `{ data: [{ event, score, components, reasons }], strategy }` |
| `GET /api/me/interests` | користувач | `{ categoryIds, keywords }` |
| `PUT /api/me/interests` | користувач | `{ categoryIds }` (до 50 id, лише активні категорії) |
| `PATCH /api/me/preferences` | користувач | `{ keywords }` (до 500 символів, порожнє очищає) |
| `GET /api/admin/stats` | ADMIN | користувачі/події/бронювання/підтверджені/скасовані/дохід |
| `GET /api/admin/reports/summary` | ADMIN | підсумки + `ticketsSold` і дохід за періодом (`dateFrom/dateTo`) |
| `GET /api/admin/reports/events` | ADMIN | події: бронювання, продані, дохід, заповнюваність (`sort=occupancy\|revenue\|bookings`) |
| `GET /api/admin/reports/categories` | ADMIN | категорії: події, бронювання, квитки, дохід |
| `GET /api/admin/reports/monthly` | ADMIN | місяці `YYYY-MM`: бронювання, квитки, дохід (`months` 1–24) |
| `GET /api/admin/reports/demand` | ADMIN | списки високого/низького попиту + пороги |

Каталог кодів помилок (усі підтверджені grep-пошуком у `src/`):

| Код | HTTP | Значення |
|-----|------|----------|
| `VALIDATION_ERROR` | 400 | неуспішна Zod-валідація; також `REPORT_*` помилки параметрів звітів |
| `REPORT_PAGE_INVALID` / `REPORT_LIMIT_INVALID` / `REPORT_SORT_INVALID` | 400 | некоректні `page/limit/sort` звіту подій |
| `REPORT_MONTHS_INVALID` | 400 | `months` поза 1–24 |
| `REPORT_DATE_INVALID` / `REPORT_DATE_RANGE_INVALID` | 400 | погана дата / `dateFrom` пізніше `dateTo` |
| `CATEGORY_INVALID` | 400/404 | невідома або неактивна категорія (події, інтереси, фільтри) |
| `EVENT_PUBLISH_PAST` | 409 | публікація події з датою в минулому |
| `EVENT_STATUS_TRANSITION_INVALID` | 409 | недопустимий перехід статусу (зокрема явний вихід організатора із SUSPENDED) |
| `EVENT_CAPACITY_BELOW_SOLD` | 409 | `totalTickets` нижче вже проданих |
| `EVENT_HAS_BOOKINGS` | 409 | видалення події з бронюваннями |
| `EVENT_SUSPENDED` | 409 | бронювання призупиненої події |
| `EVENT_ORGANIZER_FORBIDDEN` | 403 | організатор чіпає чужу або платформну подію |
| `ORGANIZER_REQUEST_EXISTS` | 409 | повторна PENDING-заявка |
| `ORGANIZER_REQUEST_ROLE_INVALID` | 403 | заявку подає не-USER |
| `ORGANIZER_REQUEST_NOT_FOUND` | 404 | статусу/заявки немає |
| `ORGANIZER_REQUEST_NOT_PENDING` | 409 | повторний розгляд вирішеної заявки |
| `ORGANIZER_REQUEST_REASON_REQUIRED` | 400 | відхилення без причини |
| `USER_NOT_ORGANIZER` | 409 | відкликання ролі в не-організатора |
| `EVENT_NOT_PUBLISHED` / `EVENT_CANCELLED` | 409 | бронювання чернетки / скасованої події |
| `BOOKING_EVENT_PAST` | 409 | бронювання минулої події |
| `BOOKING_CANCEL_WINDOW_CLOSED` | 409 | скасування менш ніж за 24 год до події |
| `CATEGORY_DUPLICATE` | 409 | дублікат назви/slug категорії |
| `CATEGORY_IN_USE` | 409 | видалення категорії з подіями/інтересами (деактивуйте) |
| без коду, 409 | 409 | перепродаж (`Only N tickets available`) і дублікат (`already have a booking`) — клієнт розрізняє за текстом і показує українське повідомлення |
| 401 / 403 / 404 / 429 | різні | сесія недійсна / бракує прав / не знайдено / забагато спроб |

## Рекомендаційна система

Формула (єдине джерело — `src/domain/recommendation.ts:5-12,96-105`):

```
score = 0.35·interest + 0.20·history + 0.15·text
      + 0.15·popularity + 0.10·recency + 0.05·capacity
```

Усі компоненти нормалізовано до 0..1, ваги в сумі дають 1, тож `score` — 0..1
(інтерфейс показує відсотком). Входи: інтереси (збіг категорії), історія
бронювань (афінність), схожість тексту (токени назви+опису), популярність
(продані квитки), близькість дати (горизонт 90 днів), частка вільних місць.
Холодний старт: без інтересів та історії стратегія `auto` повертає популярні
(`src/modules/recommendations/strategy.factory.ts`), інтерфейс чесно каже
«популярне» і пропонує обрати інтереси. Пояснення — 1–3 готові українські
рядки (`buildReasons`): збіг інтересів, схожі відвідування, популярність,
«відбудеться незабаром».

Обмеження: це зважена евристика, а не ML — є петля зворотного звʼязку
популярності; текстова схожість — токенна, без семантики; історія враховує лише
підтверджені бронювання.

Звіти рахуються так: заповнюваність `soldTickets / totalTickets`
(`src/domain/reporting.ts`); попит — високий при `occupancy ≥ 0.8`, низький
при `< 0.3`; місячні кошики `YYYY-MM` (UTC) з нульовим заповненням; скасовані
бронювання ніколи не дають квитків/доходу.

## Патерни проєктування

| Патерн | Задача | Де |
|--------|--------|----|
| Repository | Ізолювати Prisma/SQL від сервісів; тести на фейках | `src/repositories/*` |
| Strategy + Factory | Ранжування рекомендацій; вибір стратегії (`personalized`/`popularity`/`upcoming`) | `src/modules/recommendations/strategies.ts`, `strategy.factory.ts` |
| Observer | Посткомітна інвалідація кешу (події, категорії, рекомендації) поза транзакцією | `src/observers/booking.observer.ts` |

## UML

Джерела — Mermaid у `docs/uml/` (імена сутностей, ендпоїнти й коди звірено з кодом):

- [Прецеденти](docs/uml/use-case.md) — актори Гість/USER/ORGANIZER/ADMIN, покриття FR-1–FR-10.
- [Класи](docs/uml/class.md) — User, Category, Event, UserInterest, Booking, OrganizerRequest + енуми.
- [Послідовність бронювання](docs/uml/sequence-booking.md) — транзакція `FOR UPDATE`, observer/кеш, гілки дубліката й 24-годинного вікна.
- [Діяльність](docs/uml/activity.md) — скасування з 24-годинним вікном, політика деактивації категорій і гілка модерації організаторів/SUSPENDED.

## Локальний запуск

Передумови: Node.js 20+, Docker (для MySQL і Redis), npm.

```bash
# 1. Залежності бекенда й фронтенда
npm install
npm --prefix frontend install

# 2. Змінні оточення
cp .env.example .env
cp .env.test.example .env.test
cp frontend/.env.example frontend/.env   # VITE_API_URL=http://localhost:3000

# 3. MySQL і Redis
docker compose up mysql redis -d

# 4. Клієнт Prisma й схема
npm run db:generate
npm run db:push

# 4a. Окрема test-база (назва закінчується на _test)
npm run db:test:push

# 5. (Необовʼязково) Тестові дані
npm run db:seed
```

Розробка:

```bash
npm run dev            # API на http://localhost:3000, Swagger на /docs
npm --prefix frontend run dev   # UI на http://localhost:5173
```

Продакшн-збірки:

```bash
npm run build && npm start
npm --prefix frontend run build
```

## Docker

```bash
docker compose up --build        # повний стек: api + mysql + redis + frontend
docker compose up mysql redis -d # лише інфраструктура для локальної розробки
```

| Сервіс | Образ | Порт хоста → контейнера |
|--------|-------|-------------------------|
| `api` | збірка з `Dockerfile` (Node 22) | `3000 → 3000` |
| `mysql` | `mysql:8.4` | `3307 → 3306` |
| `redis` | `redis:7-alpine` | `6380 → 6379` |
| `frontend` | збірка з `frontend/Dockerfile` (Node 22 → `nginx:alpine`) | `5173 → 5173` |

API в Docker виконує `prisma migrate deploy` перед стартом; дані MySQL живуть
в іменованому томі `mysql_data`. Фронтенд — статична збірка Vite за nginx
(`frontend/nginx.conf`, SPA-fallback); бекенд викликається напряму за
`VITE_API_URL` (запікається в образ через `ARG`, див. `frontend/Dockerfile`).

## Змінні оточення

| Змінна | Де | Призначення |
|--------|----|-------------|
| `PORT` / `HOST` | `.env` | порт/хост API (3000 / 0.0.0.0) |
| `NODE_ENV` | `.env` | `development` \| `production` (`test` у `.env.test`) |
| `DATABASE_URL` | `.env` / `.env.test` | MySQL-рядок; у test — окрема база із суфіксом `_test` |
| `REDIS_URL` | `.env` / `.env.test` | Redis-рядок |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | `.env` / `.env.test` | секрети JWT (локальні значення — лише для розробки) |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | `.env` | `15m` / `7d` |
| `CORS_ORIGIN` | `.env` | дозволений origin фронтенда (`http://localhost:5173`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `.env` | адмін для сида (`admin@ticket.local` / `admin123` — змінити в продакшні) |
| `VITE_API_URL` | `frontend/.env` | базова адреса API для фронтенда |

## Тести

```bash
npm run typecheck        # tsc --noEmit
npm run lint             # eslint src/
npm test                 # юніт-тести (in-memory фейки)
npm run test:coverage    # ті ж тести + покриття v8
npm run test:integration # інтеграційні (реальні MySQL _test + Redis, переважно CI)
npm run test:all         # unit + integration
npm --prefix frontend run build      # tsc -b + vite build
npm --prefix frontend run typecheck  # tsc -b
npm --prefix frontend run lint       # oxlint
```

Що доводить кожен набір:

- **Юніт** (20 файлів, 347 тестів): бронювання й повернення місткості,
  відмова перепродажу/дубліката (409), реактивація скасованого, скасування за
  межами/всередині 24 год (`BOOKING_CANCEL_WINDOW_CLOSED`), заборони минулих/
  чернеток/скасованих/розпроданих, підлога місткості адміна, детерміновані
  пошук/фільтри/сортування/пагінація, точний рахунок рекомендацій (0.59) й
  українські пояснення, холодний старт.
- **Покриття**: Statements 94.95% (847/892) · Branches 88.5% (354/400) ·
  Functions 97.66% (167/171) · Lines 95.23% (820/861).
- **Інтеграційні** (18 тестів, виконано локально з MySQL і Redis): health, register+login, logout-blacklist, створення/
  оновлення події адміном, бронювання+скасування з реальною місткістю,
  приховування чернеток, узгодженість звіту, оновлення стратегії після інтересів,
  заявки організаторів, оновлення ролі через refresh, скасування бронювань
  разом зі скасуванням події, власність подій, призупинення й відкликання ролі.
- Юніт-тести в пісочниці без MySQL/Redis потребують ті ж змінні, що дає CI
  (`DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`),
  інакше 10 файлів аварійно завершуються в `src/config/env.ts` — відома умова
  середовища, не помилка коду.

## Обмеження та подальша робота

- Немає живої пошти/SMS, QR-контролю, схеми залу, аркуша очікування.
- Популярність має петлю зворотного звʼязку; текстова схожість — без семантики.
- Рекомендації кешуються — після зміни інтересів перший запит може бути
  простроченим на TTL (інтерфейс перезапитує після збереження).
- Адмін-звіти — наекранні таблиці без діаграм і CSV-експорту (свідомо поза межами).
- Локальні секрети й сід-пароль — лише для розробки/захисту.

Подальша робота: експорт CSV, діаграми попиту, пагінація/пошук в адмін-таблицях,
e2e-тести фронтенда, rate-limit за IP для логіна, багатомовність.

## Поза межами проєкту

Оплата й повернення коштів, реальні email/SMS, QR check-in, карти місць,
аркуші очікування, мобільний застосунок, мікросервіси, навчання ML-моделей,
зовнішні LLM-API, бюро знахідок.

## English summary

TicketBooking is a Ukrainian-first web system for public-event ticketing:
role-based auth (JWT, roles `USER|ORGANIZER|ADMIN`), event lifecycle
(`DRAFT|PUBLISHED|SUSPENDED|CANCELLED`) with organizer self-service
(`/organizer/events`) and admin moderation (suspend/restore, application review
at `/admin/requests`, demote with event suspension; the client renews the token after
approval), category directory (deactivation instead of deletion),
transactional booking with a 24-hour cancellation cutoff, on-screen admin
reports (occupancy, popularity, monthly activity, demand bands), and
explainable weighted recommendations (`0.35/0.20/0.15/0.15/0.10/0.05`,
popularity cold start).
Stack: Fastify 5 + Prisma 7 + MySQL 8 + Redis 7 backend, React 19 + Tailwind v4
frontend, full Docker Compose setup. Tests: 347 unit tests (95.23% measured line
coverage) + 18 integration tests executed against MySQL and Redis; live API reference at `/docs`.

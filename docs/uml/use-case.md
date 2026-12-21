# Діаграма прецедентів (Use Case)

Актори: **Гість**, **Користувач (USER)**, **Організатор (ORGANIZER)**,
**Адміністратор (ADMIN)**.
Покриття функціональних вимог FR-1–FR-10 (див. README).

```mermaid
flowchart TB
    Guest["Гість"]
    User["Користувач (USER)"]
    Organizer["Організатор (ORGANIZER)"]
    Admin["Адміністратор (ADMIN)"]

    subgraph Auth["FR-1 · Автентифікація"]
        UC_Register["Реєстрація<br/>POST /api/auth/register"]
        UC_Login["Вхід / оновлення сесії<br/>POST /api/auth/login|refresh"]
        UC_Profile["Перегляд профілю<br/>GET /api/auth/me"]
    end

    subgraph Discovery["FR-3 · FR-4 · Перегляд і пошук"]
        UC_Browse["Перегляд подій<br/>GET /api/events"]
        UC_Detail["Деталі події<br/>GET /api/events/:id"]
        UC_Search["Пошук і фільтри<br/>?search, category, dateFrom/To,<br/>min/maxPrice, availability, sort"]
    end

    subgraph Booking["FR-5 · FR-6 · Бронювання"]
        UC_Book["Бронювання квитків<br/>POST /api/bookings"]
        UC_History["Історія бронювань<br/>GET /api/bookings"]
        UC_Cancel["Скасування (не пізніше 24 год)<br/>PATCH /api/bookings/:id/cancel"]
    end

    subgraph Personal["FR-8 · Рекомендації"]
        UC_Interests["Керування інтересами<br/>GET+PUT /api/me/interests<br/>PATCH /api/me/preferences"]
        UC_Reco["Персоналізовані рекомендації<br/>GET /api/recommendations"]
    end

    subgraph Manage["FR-2 · FR-9 · Керування (адмін)"]
        UC_EventCRUD["Створення / редагування /<br/>публікація / скасування / видалення<br/>POST+PUT+DELETE /api/events"]
        UC_CatCRUD["Створення / перейменування /<br/>деактивація категорій<br/>POST+PATCH /api/categories"]
        UC_Reports["Звіти: totals, occupancy,<br/>popularity, monthly, demand<br/>GET /api/admin/stats|reports/*"]
    end

    subgraph Org["FR-10 · FR-2 · Організатори і модерація"]
        UC_Apply["Заявка на роль організатора<br/>POST+GET /api/me/organizer-request"]
        UC_OwnEvents["Власні події<br/>POST+PUT+DELETE /api/events (own only)"]
        UC_Review["Розгляд заявок<br/>GET+PATCH /api/admin/organizer-requests"]
        UC_Moderate["Призупинення / відновлення<br/>POST /api/events/:id/suspend<br/>PUT status SUSPENDED→PUBLISHED|DRAFT"]
        UC_Demote["Відкликання ролі<br/>POST /api/admin/organizers/:userId/demote"]
    end

    Guest --> UC_Register
    Guest --> UC_Login
    Guest --> UC_Browse
    Guest --> UC_Detail
    Guest --> UC_Search

    User --> UC_Login
    User --> UC_Profile
    User --> UC_Browse
    User --> UC_Detail
    User --> UC_Search
    User --> UC_Book
    User --> UC_History
    User --> UC_Cancel
    User --> UC_Interests
    User --> UC_Reco
    User --> UC_Apply

    Organizer --> UC_Login
    Organizer --> UC_Profile
    Organizer --> UC_Browse
    Organizer --> UC_Book
    Organizer --> UC_OwnEvents

    Admin --> UC_Login
    Admin --> UC_Profile
    Admin --> UC_Browse
    Admin --> UC_EventCRUD
    Admin --> UC_CatCRUD
    Admin --> UC_Reports
    Admin --> UC_Review
    Admin --> UC_Moderate
    Admin --> UC_Demote

    UC_Cancel -. "409 BOOKING_CANCEL_WINDOW_CLOSED,<br/>якщо до події менше 24 год" .-> UC_Cancel
    UC_EventCRUD -. "409 EVENT_HAS_BOOKINGS,<br/>якщо є бронювання" .-> UC_EventCRUD
    UC_CatCRUD -. "деактивація замість видалення;<br/>409 CATEGORY_IN_USE" .-> UC_CatCRUD
    UC_Apply -. "409 ORGANIZER_REQUEST_EXISTS;<br/>роль оновлюється через refresh токена" .-> UC_Apply
    UC_OwnEvents -. "403 EVENT_ORGANIZER_FORBIDDEN (чужа);<br/>правка SUSPENDED → auto-DRAFT" .-> UC_OwnEvents
    UC_Moderate -. "SUSPENDED невидима публічно;<br/>409 EVENT_SUSPENDED при бронюванні" .-> UC_Moderate
```

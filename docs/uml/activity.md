# Діаграма діяльності (Activity)

Гілка скасування бронювання з 24-годинним вікном
(`BOOKING_CANCEL_WINDOW_CLOSED`) та політика деактивації категорій
(`CATEGORY_IN_USE` — деактивація замість видалення).

```mermaid
flowchart TD
    Start(["Користувач натискає Скасувати бронювання"])
    SendCancel["PATCH /api/bookings/:id/cancel"]
    CheckWindow{"До початку події<br/>залишилось ≥ 24 год?"}
    DenyCancel["409 BOOKING_CANCEL_WINDOW_CLOSED<br/>Скасування можливе не пізніше ніж<br/>за 24 години до початку події"]
    DoCancel["Позначити бронювання CANCELLED<br/>і повернути квитки в продаж"]
    Invalidate1["Спостерігач: інвалідувати кеш події"]
    EndCancel(["Бронювання скасовано (200)"])

    Start --> SendCancel --> CheckWindow
    CheckWindow -- "Ні" --> DenyCancel
    CheckWindow -- "Так" --> DoCancel --> Invalidate1 --> EndCancel

    StartCat(["Адмін прибирає категорію"])
    HasRefs{"Категорія пов'язана<br/>з подіями або інтересами?"}
    DenyDelete["409 CATEGORY_IN_USE<br/>Видалення заборонено"]
    Deactivate["PATCH /api/categories/:id<br/>{isActive: false}"]
    Invalidate2["Спостерігач: інвалідувати кеш категорій"]
    EndCat(["Категорія деактивована:<br/>прихована з публічних фільтрів,<br/>історія збережена"])

    StartCat --> HasRefs
    HasRefs -- "Так" --> DenyDelete --> Deactivate
    HasRefs -- "Ні" --> Deactivate
    Deactivate --> Invalidate2 --> EndCat
```

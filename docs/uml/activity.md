# Діаграма діяльності (Activity)

Гілка скасування бронювання з 24-годинним вікном
(`BOOKING_CANCEL_WINDOW_CLOSED`), політика деактивації категорій
(`CATEGORY_IN_USE` — деактивація замість видалення) та гілка модерації
організаторів (заявка → схвалення/відхилення, `SUSPENDED` → відновлення або
auto-`DRAFT` правкою власника).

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

    StartOrg(["USER подає заявку"])
    SendApply["POST /api/me/organizer-request<br/>{message?}"]
    HasPending{"Вже є PENDING-заявка<br/>або роль не USER?"}
    DenyApply["409 ORGANIZER_REQUEST_EXISTS<br/>або 403 ORGANIZER_REQUEST_ROLE_INVALID"]
    Pending(["Заявка PENDING"])
    Review{"Рішення адміна?"}
    NeedReason["Причина обов'язкова<br/>400 ORGANIZER_REQUEST_REASON_REQUIRED"]
    Rejected(["REJECTED + reason"])
    Approved(["APPROVED → роль ORGANIZER<br/>токен оновлюється через refresh"])

    StartOrg --> SendApply --> HasPending
    HasPending -- "Так" --> DenyApply
    HasPending -- "Ні" --> Pending --> Review
    Review -- "Відхилити без причини" --> NeedReason --> Review
    Review -- "Відхилити з причиною" --> Rejected
    Review -- "Схвалити" --> Approved

    StartMod(["Адмін зупиняє подію"])
    SendSuspend["POST /api/events/:id/suspend<br/>{reason}"]
    Suspended(["SUSPENDED + suspendReason<br/>невидима публічно, 409 EVENT_SUSPENDED"])
    Restore{"Хто відновлює?"}
    AdminRestore["Адмін: PUT status →<br/>PUBLISHED|DRAFT|CANCELLED<br/>(reason очищається)"]
    OrgEdit["Організатор редагує контент →<br/>auto-DRAFT на повторну модерацію"]

    StartMod --> SendSuspend --> Suspended --> Restore
    Restore -- "Адмін" --> AdminRestore
    Restore -- "Власник" --> OrgEdit
```

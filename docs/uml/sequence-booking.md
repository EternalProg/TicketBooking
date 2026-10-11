# Діаграма послідовності: бронювання (Sequence)

Потік `POST /api/bookings` → валідація → транзакція `SELECT ... FOR UPDATE` →
спостерігач (інвалідація кешу) → відповідь, плюс гілки дубліката й
скасування з 24-годинним вікном (`PATCH /api/bookings/:id/cancel`).

```mermaid
sequenceDiagram
    actor U as Користувач
    participant UI as Frontend
    participant API as Fastify API
    participant S as BookingsService
    participant DB as MySQL (транзакція)
    participant O as BookingObserver (Redis)

    U ->> UI: Обрати подію і кількість
    UI ->> API: POST /api/bookings {eventId, quantity}
    API ->> S: create(userId, eventId, quantity)

    alt подія не PUBLISHED
        S -->> UI: 409 EVENT_NOT_PUBLISHED / EVENT_CANCELLED / EVENT_SUSPENDED
    else подія в минулому
        S -->> UI: 409 BOOKING_EVENT_PAST
    else квитків менше за quantity
        S -->> UI: 409 без коду (Only N tickets available)
    else дублікат підтвердженого бронювання
        S -->> UI: 409 без коду (already have a booking)
    else перевірки пройдено
        S ->> DB: SELECT ... FOR UPDATE (рядок події)
        alt скасоване бронювання існує (реактивація)
            S ->> DB: UPDATE booking → CONFIRMED, decrement повної кількості
        else нове бронювання
            S ->> DB: INSERT booking + decrement availableTickets
        end
        S ->> O: notify event.mutated (інвалідація кешу події)
        S -->> UI: 201 бронювання
    end

    U ->> UI: Скасувати бронювання
    UI ->> API: PATCH /api/bookings/:id/cancel
    API ->> S: cancel(bookingId, userId)

    alt до події менше 24 годин
        S -->> UI: 409 BOOKING_CANCEL_WINDOW_CLOSED
    else вікно дотримано
        S ->> DB: UPDATE booking → CANCELLED + повернення квитків
        S ->> O: notify event.mutated (інвалідація кешу події)
        S -->> UI: 200 {id, status}
    end
```

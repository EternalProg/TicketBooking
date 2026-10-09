# Діаграма класів (Class)

Відповідає `prisma/schema.prisma`: моделі `User`, `Category`, `Event`,
`UserInterest`, `Booking` та енуми `Role`, `EventStatus`, `BookingStatus`.

```mermaid
classDiagram
    class Role {
        <<enumeration>>
        USER
        ADMIN
    }

    class EventStatus {
        <<enumeration>>
        DRAFT
        PUBLISHED
        CANCELLED
    }

    class BookingStatus {
        <<enumeration>>
        CONFIRMED
        CANCELLED
    }

    class User {
        +String id
        +String email
        +String password
        +String name
        +Role role
        +String preferenceKeywords
    }

    class Category {
        +String id
        +String name
        +String slug
        +Boolean isActive
    }

    class Event {
        +String id
        +String title
        +String description
        +DateTime date
        +String location
        +Int totalTickets
        +Int availableTickets
        +Decimal price
        +String imageUrl
        +EventStatus status
        +String categoryId
        +String createdById
    }

    class UserInterest {
        +String id
        +String userId
        +String categoryId
    }

    class Booking {
        +String id
        +Int quantity
        +Decimal totalPrice
        +BookingStatus status
        +String userId
        +String eventId
    }

    User --> Role : role
    Event --> EventStatus : status
    Booking --> BookingStatus : status
    User "1" --> "0..*" Event : створює (createdBy)
    User "1" --> "0..*" Booking : бронює
    User "1" --> "0..*" UserInterest : має інтереси
    Category "1" --> "0..*" Event : містить
    Category "1" --> "0..*" UserInterest : цікавить
    Event "1" --> "0..*" Booking : має бронювання

    note for Booking "Унікальна пара (userId, eventId):<br/>одне активне бронювання на подію"
    note for UserInterest "Унікальна пара (userId, categoryId)"
    note for Category "Видалення заблоковано (409 CATEGORY_IN_USE),<br/>якщо є події або інтереси, — лише деактивація"
    note for Event "Життєвий цикл: DRAFT → PUBLISHED → CANCELLED;<br/>видалення заблоковано (409 EVENT_HAS_BOOKINGS),<br/>якщо є бронювання"
```

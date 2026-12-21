# Діаграма класів (Class)

Відповідає `prisma/schema.prisma`: моделі `User`, `Category`, `Event`,
`UserInterest`, `Booking`, `OrganizerRequest` та енуми `Role`,
`EventStatus`, `BookingStatus`, `OrganizerRequestStatus`.

```mermaid
classDiagram
    class Role {
        <<enumeration>>
        USER
        ADMIN
        ORGANIZER
    }

    class EventStatus {
        <<enumeration>>
        DRAFT
        PUBLISHED
        CANCELLED
        SUSPENDED
    }

    class BookingStatus {
        <<enumeration>>
        CONFIRMED
        CANCELLED
    }

    class OrganizerRequestStatus {
        <<enumeration>>
        PENDING
        APPROVED
        REJECTED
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
        +String suspendReason
        +String categoryId
        +String createdById
        +String organizerId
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

    class OrganizerRequest {
        +String id
        +String userId
        +OrganizerRequestStatus status
        +String message
        +String reason
        +String reviewedBy
        +DateTime reviewedAt
        +DateTime decidedAt
    }

    User --> Role : role
    Event --> EventStatus : status
    Booking --> BookingStatus : status
    OrganizerRequest --> OrganizerRequestStatus : status
    User "1" --> "0..*" Event : створює (createdBy)
    User "1" --> "0..*" Event : володіє (organizerId, NULL для платформних)
    User "1" --> "0..*" Booking : бронює
    User "1" --> "0..*" UserInterest : має інтереси
    User "1" --> "0..*" OrganizerRequest : подає (userId)
    User "1" --> "0..*" OrganizerRequest : розглядає (reviewedBy)
    Category "1" --> "0..*" Event : містить
    Category "1" --> "0..*" UserInterest : цікавить
    Event "1" --> "0..*" Booking : має бронювання

    note for Booking "Унікальна пара (userId, eventId):<br/>одне активне бронювання на подію"
    note for UserInterest "Унікальна пара (userId, categoryId)"
    note for Category "Видалення заблоковано (409 CATEGORY_IN_USE),<br/>якщо є події або інтереси, — лише деактивація"
    note for Event "Життєвий цикл: DRAFT → PUBLISHED|CANCELLED|SUSPENDED;<br/>PUBLISHED → CANCELLED|SUSPENDED;<br/>SUSPENDED → PUBLISHED|DRAFT|CANCELLED (модерація);<br/>CANCELLED — термінальний. Призупинені події<br/>невидимі публічно й не бронюються (409 EVENT_SUSPENDED);<br/>видалення заблоковано (409 EVENT_HAS_BOOKINGS),<br/>якщо є бронювання"
    note for OrganizerRequest "Одна PENDING-заявка на користувача (409 ORGANIZER_REQUEST_EXISTS);<br/>схвалення → ORGANIZER (токен оновлюється через refresh)"
```

export type Role = "USER" | "ADMIN" | "ORGANIZER";

export type EventStatus = "DRAFT" | "PUBLISHED" | "CANCELLED" | "SUSPENDED";

export type OrganizerRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface HealthStatus {
  status: "ok" | "degraded";
  checks: Record<string, string>;
  timestamp: string;
}

export interface CategoryResponse {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EventCategory {
  id: string;
  name: string;
  slug: string;
}

export interface EventResponse {
  id: string;
  title: string;
  description: string;
  date: string;
  location: string;
  totalTickets: number;
  availableTickets: number;
  price: number;
  imageUrl: string | null;
  status: EventStatus;
  suspendReason: string | null;
  organizerId: string | null;
  category: EventCategory;
  createdBy: { id: string; name: string };
  createdAt: string;
  soldTickets: number;
  occupancy: number;
}

export interface BookingResponse {
  id: string;
  eventId: string;
  quantity: number;
  totalPrice: number;
  status: string;
  event: {
    id: string;
    title: string;
    date: string;
    location: string;
    imageUrl: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface AdminBookingResponse {
  id: string;
  eventId: string;
  userId: string;
  quantity: number;
  totalPrice: number;
  status: string;
  user: { id: string; name: string; email: string };
  event: { id: string; title: string; date: string; location: string };
  createdAt: string;
  updatedAt: string;
}

export interface OrganizerRequestResponse {
  id: string;
  userId: string;
  status: OrganizerRequestStatus;
  message: string | null;
  reason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface OrganizerRequestDetailResponse extends OrganizerRequestResponse {
  user: { id: string; name: string; email: string };
}

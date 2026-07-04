export type Role = "USER" | "ADMIN";

export interface HealthStatus {
  status: "ok" | "degraded";
  checks: Record<string, string>;
  timestamp: string;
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
  category: string | null;
  createdBy: { id: string; name: string };
  createdAt: string;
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

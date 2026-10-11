import { AdminEventsPage } from "../admin/Events.tsx";

/**
 * Organizer events (`/organizer/events`, `RequireOrganizer`).
 *
 * Thin wrapper over the admin event table+form with `scope="own"`: same
 * typed endpoints (`lib/admin.ts` create/update/delete + `lib/events.ts`
 * list). Owner scoping is server-side — with an ORGANIZER token the backend
 * list returns only owned rows in every status, including pagination, so no
 * client-side narrowing is needed. Backend ownership
 * (`EVENT_ORGANIZER_FORBIDDEN`) and the SUSPENDED auto-DRAFT rule still
 * apply server-side; moderation (suspend/restore) stays admin-only.
 */
export function OrganizerEventsPage() {
  return <AdminEventsPage scope="own" />;
}

import { apiRequest } from "@/lib/api";

const BASE = "/me/chef/days-off";

// Upcoming days off as plain dates like "2026-12-25", earliest first.
export function fetchMyDaysOff() {
  return apiRequest<{ dates: string[] }>(BASE);
}

export function addDayOff(date: string) {
  return apiRequest<{ date: string }>(BASE, {
    method: "POST",
    body: { date },
  });
}

export function removeDayOff(date: string) {
  return apiRequest<{ message: string }>(
    `${BASE}/${encodeURIComponent(date)}`,
    { method: "DELETE" },
  );
}
"use client";

import { CalendarCheck, ChefHat, ReceiptText, Store, Wallet } from "lucide-react";
import { useState } from "react";
import { AdminBookingPayouts } from "@/components/admin/admin-booking-payouts";
import { AdminBookings } from "@/components/admin/admin-bookings";
import { AdminChefs } from "@/components/admin/admin-chefs";
import { AdminPayouts } from "@/components/admin/admin-payouts";
import { AdminOrders } from "@/components/admin/admin-orders";
import { AdminRestaurants } from "@/components/admin/admin-restaurants";
import { Button } from "@/components/ui/button";

type Section = "restaurants" | "chefs" | "orders" | "payouts" | "bookings";

const SECTIONS: { id: Section; label: string; Icon: typeof Store }[] = [
  { id: "restaurants", label: "Restaurants", Icon: Store },
  { id: "chefs", label: "Home Visit Chefs", Icon: ChefHat },
  { id: "orders", label: "Orders", Icon: ReceiptText },
  { id: "payouts", label: "Payouts", Icon: Wallet },
  { id: "bookings", label: "Chef bookings", Icon: CalendarCheck },
];

// Switches between the restaurant and home chef review lists. Only one is shown at a time.
export function AdminDashboard() {
  const [section, setSection] = useState<Section>("restaurants");

  return (
    <div className="space-y-8">
      <nav aria-label="Section" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {SECTIONS.map(({ id, label, Icon }) => (
          <Button
            key={id}
            type="button"
            variant={section === id ? "default" : "outline"}
            aria-pressed={section === id}
            onClick={() => setSection(id)}
            className="h-auto flex-col gap-2 rounded-2xl px-3 py-4"
          >
            <Icon aria-hidden="true" className="size-6" />
            {label}
          </Button>
        ))}
      </nav>

      {section === "restaurants" ? <AdminRestaurants /> : null}
      {section === "chefs" ? <AdminChefs /> : null}
      {section === "orders" ? <AdminOrders /> : null}
      {section === "payouts" ? <AdminPayouts /> : null}
      {section === "bookings" ? <div className="space-y-8">
          <AdminBookingPayouts />
          <AdminBookings />
        </div> : null}
    </div>
  );
}
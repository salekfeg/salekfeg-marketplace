"use client";

import { useState } from "react";
import { AdminBookings } from "@/components/admin/admin-bookings";
import { AdminChefs } from "@/components/admin/admin-chefs";
import { AdminPayouts } from "@/components/admin/admin-payouts";
import { AdminOrders } from "@/components/admin/admin-orders";
import { AdminRestaurants } from "@/components/admin/admin-restaurants";
import { Button } from "@/components/ui/button";

type Section = "restaurants" | "chefs" | "orders" | "payouts" | "bookings";

// Switches between the restaurant and home chef review lists. Only one is shown at a time.
export function AdminDashboard() {
  const [section, setSection] = useState<Section>("restaurants");

  return (
    <div className="space-y-8">
      <nav aria-label="Section" className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={section === "restaurants" ? "default" : "outline"}
          aria-pressed={section === "restaurants"}
          onClick={() => setSection("restaurants")}
          className="h-11 rounded-full px-6"
        >
          Restaurants
        </Button>
        <Button
          type="button"
          variant={section === "chefs" ? "default" : "outline"}
          aria-pressed={section === "chefs"}
          onClick={() => setSection("chefs")}
          className="h-11 rounded-full px-6"
        >
          Home Visit Chefs
        </Button>
        <Button
          type="button"
          variant={section === "orders" ? "default" : "outline"}
          aria-pressed={section === "orders"}
          onClick={() => setSection("orders")}
          className="h-11 rounded-full px-6"
        >
          Orders
        </Button>
        <Button
          type="button"
          variant={section === "payouts" ? "default" : "outline"}
          aria-pressed={section === "payouts"}
          onClick={() => setSection("payouts")}
          className="h-11 rounded-full px-6"
        >
          Payouts
        </Button>
        <Button
          type="button"
          variant={section === "bookings" ? "default" : "outline"}
          aria-pressed={section === "bookings"}
          onClick={() => setSection("bookings")}
          className="h-11 rounded-full px-6"
        >
          Chef bookings
        </Button>
      </nav>

      {section === "restaurants" ? <AdminRestaurants /> : null}
      {section === "chefs" ? <AdminChefs /> : null}
      {section === "orders" ? <AdminOrders /> : null}
      {section === "payouts" ? <AdminPayouts /> : null}
      {section === "bookings" ? <AdminBookings /> : null}
    </div>
  );
}
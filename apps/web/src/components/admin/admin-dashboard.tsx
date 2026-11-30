"use client";

import { useState } from "react";
import { AdminChefs } from "@/components/admin/admin-chefs";
import { AdminRestaurants } from "@/components/admin/admin-restaurants";
import { Button } from "@/components/ui/button";

type Section = "restaurants" | "chefs";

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
      </nav>

      {section === "restaurants" ? <AdminRestaurants /> : <AdminChefs />}
    </div>
  );
}
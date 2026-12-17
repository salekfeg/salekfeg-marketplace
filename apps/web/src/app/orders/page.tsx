import type { Metadata } from "next";
import { MyOrders } from "@/components/orders/my-orders";

export const metadata: Metadata = { title: "My orders" };

export default function OrdersPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-6 pb-16 pt-10">
      <h1 className="mb-6 text-3xl font-semibold">My orders</h1>
      <MyOrders />
    </div>
  );
}

// An order copies the customer's name and phone from their account, so the restaurant can reach them
// about the order. Nothing the browser sends can change these.

// The same shape as the phone check at sign-up: an optional plus, then digits, spaces, brackets and hyphens.
const PHONE_PATTERN = /^\+?[0-9 ()-]{7,20}$/;

export const PHONE_REQUIRED_MESSAGE =
  'Add a phone number to your account before ordering, so the restaurant can reach you about your order.';

export type OrderContact =
  | { ok: true; name: string; phone: string }
  | { ok: false; message: string };

export function orderContactFrom(user: {
  firstName: string;
  lastName: string;
  phone: string | null;
}): OrderContact {
  const phone = user.phone?.trim().replace(/\s+/g, ' ') ?? '';
  if (!PHONE_PATTERN.test(phone)) {
    return { ok: false, message: PHONE_REQUIRED_MESSAGE };
  }

  const name = `${user.firstName} ${user.lastName}`.trim().replace(/\s+/g, ' ');
  return { ok: true, name, phone };
}
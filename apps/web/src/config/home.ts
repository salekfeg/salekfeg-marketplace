// Homepage wording lives here so it is easy to review and change.
// All of it is placeholder copy for the project owner to approve.
export const homeContent = {
  hero: {
    eyebrow: "African, Caribbean and Black diaspora food",
    title: "Food from home, wherever you are.",
    text: "Order from restaurants you will love, or book a professional home chef to cook for your next gathering.",
  },
  services: {
    restaurants: {
      title: "Order from restaurants",
      text: "Browse menus, add your favourite dishes to your cart and follow your order from the kitchen to your door.",
      cta: "Browse restaurants",
      href: "/restaurants",
    },
    chefs: {
      title: "Book home visit chefs",
      text: "Find professional chefs, send a booking request for your home visit/events, agree the details and price, then relax while they cook.",
      cta: "Find home visit chefs",
      href: "/chefs",
    },
  },
  restaurantSteps: [
    {
      title: "Find your dish",
      text: "Search by dish, cuisine or restaurant.",
    },
    {
      title: "Add to your cart",
      text: "Choose what you want from the menu.",
    },
    {
      title: "Pay and track",
      text: "Pay online and follow your order's progress.",
    },
  ],
  chefSteps: [
    {
      title: "Choose a chef",
      text: "Read profiles, see their specialities and reviews.",
    },
    {
      title: "Send a request",
      text: "Tell them the date, place, number of guests and what you would like cooked.",
    },
    {
      title: "Agree and pay",
      text: "Review the final price and details, approve them, then pay to confirm your booking.",
    },
  ],
  cuisines: {
    title: "Cuisines we are starting with",
    text: "More African and Caribbean cuisines will follow as the platform grows.",
    list: ["Nigerian", "Ghanaian", "Jamaican", "Other African", "Other Caribbean"],
  },
} as const;
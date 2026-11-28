export interface ChefSubmissionFields {
  displayName: string;
  bio: string | null;
  cuisines: string[];
  serviceAreas: string[];
  // The database column can be empty, which is treated as "no days".
  availableWeekdays: number[] | null;
  // How many packages customers can see. Hidden packages are not counted.
  activePackageCount: number;
}

const isBlank = (value: string | null) => value === null || value.trim() === '';

// What must be filled in before a chef profile can be sent for review.
// Returns one plain-English message per missing item. An empty list means it is ready.
export function missingForChefSubmission(chef: ChefSubmissionFields): string[] {
  const missing: string[] = [];

  if (isBlank(chef.displayName)) missing.push('Add a display name before submitting.');
  if (isBlank(chef.bio)) missing.push('Add a short bio before submitting.');
  if (chef.cuisines.length === 0) {
    missing.push('Choose at least one cuisine before submitting.');
  }
  if (chef.serviceAreas.length === 0) {
    missing.push('Add at least one area you cover before submitting.');
  }
  if ((chef.availableWeekdays ?? []).length === 0) {
    missing.push('Choose at least one day you take bookings before submitting.');
  }
  if (chef.activePackageCount < 1) {
    missing.push(
      'Add at least one package that customers can see before submitting.',
    );
  }

  return missing;
}
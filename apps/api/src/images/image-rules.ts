// The image rules, in one place. The upload preset, the signing code and the checks all use these.

// The name of the signed upload preset in Cloudinary.
export const UPLOAD_PRESET_NAME = 'salekfeg_listing_signed';

// The only formats we accept. Cloudinary stores the format name without a dot.
export const ALLOWED_FORMATS = ['jpg', 'png', 'webp'] as const;

// The largest file we keep. Our API checks the real size after the upload and deletes anything bigger.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// The preset shrinks images so neither side is longer than this many pixels.
export const MAX_IMAGE_DIMENSION = 2000;

// The most photos a chef may keep in their portfolio gallery. This is also a cost control: storage
// and delivery are paid for in Cloudinary credits. Lowering it later never removes existing photos.
export const MAX_PORTFOLIO_IMAGES = 8;
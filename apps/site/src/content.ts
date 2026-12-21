// Content the salon owner supplies. Placeholders stay clearly marked until real ones arrive.

// Gallery: put real photos of the salon's work in apps/site/public/gallery/ and set src, e.g. 'gallery/bridal-1.webp'.
export const GALLERY: { label: string; src?: string }[] = [
  { label: 'Hair cuts' }, { label: 'Hair colour' }, { label: 'Bridal' },
  { label: 'Makeup' }, { label: 'Spa and facials' }, { label: "Men's grooming" },
];

// Reviews: copy real reviews word for word from the salon's Google listing, with the reviewer's name as Google shows it.
// Never write reviews here that a real customer did not post.
export const REVIEWS: { name: string; text: string; stars: number }[] = [];

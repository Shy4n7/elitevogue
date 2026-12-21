// Content the salon owner supplies. Placeholders stay clearly marked until real ones arrive.

// Gallery: put real photos of the salon's work in apps/site/public/gallery/ and set src, e.g. 'gallery/bridal-1.webp'.
export const GALLERY: { label: string; src?: string }[] = [
  { label: 'Hair cuts' }, { label: 'Hair colour' }, { label: 'Bridal' },
  { label: 'Makeup' }, { label: 'Spa and facials' }, { label: "Men's grooming" },
];

// Reviews: copy real reviews word for word from the salon's Google listing, with the reviewer's name as Google shows it.
// Never write reviews here that a real customer did not post.
// Copied from Google Maps on 21 Dec 2026. First names only.
export const REVIEWS: { name: string; text: string; stars: number }[] = [
  {
    name: 'Abiya',
    stars: 5,
    text: "I visited this place for hair care and skincare services, and honestly, I had a wonderful experience! The service was absolutely amazing. The staff sister . Raji who attended to me was very humble, friendly, and caring. She made me feel so comfortable throughout the session. I enjoyed every moment, and I didn't even realize how quickly time passed! The pedicure was excellent, especially the massage. She took great care and attention to every detail. The hair care service was equally wonderful, and I absolutely loved the spa experience and the overall ambience. Everything was done with so much care and professionalism. On top of that, the prices were very affordable and reasonable. Overall, I had such a relaxing and satisfying experience. I would definitely love to visit again, and this will surely be my go-to place for my next self-care session. Highly recommended!",
  },
  {
    name: 'Praveena',
    stars: 5,
    text: 'Had an amazing haircut experience here The staff Poorni❤️ was super friendly and the service was absolutely top notch',
  },
  {
    name: 'Nila',
    stars: 5,
    text: 'Best experience among all!thank you my hairstylish mrs.Raji kaw who done a very good job with professionalism and comfort!good atmosphere and ambience must try one!',
  },
];

// Google rating shown above the reviews. Update when it changes.
export const RATING = { score: 4.8, count: 70 };

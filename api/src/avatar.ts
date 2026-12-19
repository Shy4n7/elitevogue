// Placeholder portrait for demo stylists until the owner uploads real photos.
const TONES = ['#c9a227', '#8e6bbf', '#3d8f7a', '#c0573e', '#4a7bb7', '#b5547a'];

export function demoAvatar(key: string): string {
  const n = Number(key.match(/(\d+)/)?.[1] ?? 1);
  const tone = TONES[(n - 1) % TONES.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  <rect width="200" height="200" fill="#16130d"/>
  <circle cx="100" cy="100" r="96" fill="none" stroke="${tone}" stroke-width="3"/>
  <circle cx="100" cy="78" r="34" fill="${tone}" opacity="0.85"/>
  <path d="M38 168c8-34 34-52 62-52s54 18 62 52" fill="${tone}" opacity="0.85"/>
  <text x="100" y="192" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#e8d9a8">DEMO</text>
</svg>`;
}

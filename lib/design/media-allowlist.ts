/**
 * Exact public static media paths allowed on `admin.twings.app` exclusively for the
 * `/admin/design-system` Media & Aspect Ratio Lab, Generative UX showcase, and component preview.
 *
 * Security boundary (`lib/routing/surfaces.ts` + `tests/routes/brand-host.test.ts`):
 * - NEVER include `/reel/studio-demo/*` (explicitly tested as closed on admin).
 * - NEVER include any `morphic*` files (hardline sandbox rule).
 * - Keep zero runtime dependencies so `middleware.ts` (Edge) stays lightweight.
 */
export const DESIGN_SYSTEM_MEDIA_FILES: ReadonlySet<string> = new Set([
  // 21:9 / 16:9 widescreen images & videos (plus Before/After relight pair)
  '/reel/landing/v7/hero.jpg',
  '/reel/landing/cut-beads.webp',
  '/reel/preview-brands/dark-hero-master.jpg',
  '/reel/preview-brands/dark-hero-master.mp4',
  '/reel/preview-brands/directing-stage-base.jpg',
  '/reel/preview-brands/directing-stage-relight.jpg',
  '/reel/preview-brands/master-rose-ad.jpg',
  '/reel/preview-brands/master-rose-ad.mp4',
  // 4:3 editorial images & videos
  '/reel/preview-brands/reel-aquarium-4x3.jpg',
  '/reel/preview-brands/reel-aquarium-4x3.mp4',
  '/reel/brands/city-fashion.jpg',
  // 1:1 square images & video preview
  '/reel/preview-brands/mosaic-product.jpg',
  '/reel/landing/c-garment-ours.webp',
  '/reel/preview-brands/reel-tutu-16x9.jpg',
  '/reel/preview-brands/reel-tutu-16x9.mp4',
  // 4:5 portrait feed images, videos & skin Before/After pair
  '/reel/brands/slot-1-subject-editorial.jpg',
  '/reel/preview-brands/mosaic-studio.jpg',
  '/reel/landing/c-skin-raw.webp',
  '/reel/landing/c-skin-ours.webp',
  '/reel/campaigns/retro-phone-01.jpg',
  '/reel/campaigns/retro-phone-01.mp4',
  // 9:16 vertical reels images & video
  '/reel/brands/studio-editorial-blue-1080p.jpg',
  '/reel/brands/house-runway-1080p.jpg',
  '/reel/brands/studio-rain-editorial-1080p.jpg',
  '/reel/preview-brands/reel-rain-9x16.mp4',
  // Pink v2 brand marks for preview specimens
  '/brand/twings-mark-pink.png',
  '/brand/twings-logo-pink.svg',
]);

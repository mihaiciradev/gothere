"use client";

type LoaderInput = { src: string; width: number; quality?: number };

/** Widths pre-rendered for every image in public/media (WebP; sources and licences in docs/assets.md). */
const MEDIA_WIDTHS = [480, 640, 960, 1280];

/**
 * next/image loader for the self-hosted media library: `/media/<slot>.webp` resolves to the smallest pre-rendered
 * width that covers the request, so each device downloads only what it renders. Other sources are served as-is.
 */
export default function imageLoader({ src, width }: LoaderInput): string {
  const media = /^\/media\/([a-z0-9-]+)\.webp$/.exec(src);
  if (!media) return src;
  const chosen = MEDIA_WIDTHS.find((w) => w >= width) ?? MEDIA_WIDTHS.at(-1)!;
  return `/media/${media[1]}-${chosen}.webp`;
}

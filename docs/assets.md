# Visual assets

## Brand

The symbol is a rising trajectory ending in a lime point: movement towards a destination, the moment of "go there".
Obsidian `#101010`, Acid Lime `#E5FF54`, off-white `#F5F5F0`; the `gothere.` wordmark in Space Grotesk stays as is.
A thicker drawing (`gothere-symbol-small.svg`) is used at 16 and 24 px so the mark survives favicon sizes.

| Asset | Path |
| --- | --- |
| Favicon (SVG, ICO 16/24/32/48) | `src/app/icon.svg`, `src/app/favicon.ico` |
| Apple touch icon (180) | `src/app/apple-icon.png` |
| Application icons (192, 512, maskable 512) | `public/brand/icon-*.png`, listed in `src/app/manifest.ts` |
| Symbol on tile, small-size symbol | `public/brand/gothere-symbol.svg`, `public/brand/gothere-symbol-small.svg` |
| Mark without tile (on dark, ink) | `public/brand/gothere-mark-on-dark.svg`, `public/brand/gothere-mark-ink.svg` |
| Social sharing image (1200×630) | `src/app/opengraph-image.png` (+ `.alt.txt`) |

The generators (`brand/build.mjs`, `brand/og.mjs`) and the film's copies (PNG symbol and lockups at 1024 px and up)
live in the film workspace, `E:\gothere-film\brand` and `E:\gothere-film\public\brand`.

## Photography

All photography is from [Pixabay](https://pixabay.com) under the
[Pixabay Content License](https://pixabay.com/service/license-summary/): free for commercial use, no attribution
required (we credit anyway). Not allowed: selling or redistributing unaltered copies, implying endorsement by
identifiable people, misleading or offensive use.

Rules applied when choosing: no identifiable brands, logos or real named festivals or landmarks; no AI-generated or
low-quality items (Pixabay flags); one recognisable image per fictional event and experience. Candidates were rejected
for a beer brand on a flag, a Eurovision tag, a recognisable mountain and a real light festival.

Images are self-hosted. `public/media/<slot>-<width>.webp` holds WebP renditions at 480, 640, 960 and 1280 px (the
Pixabay maximum), about 2.7 MB in total. The database stores `/media/<slot>.webp` (`events.hero_image_url`,
`experiences.image_url`, constrained by `events_hero_image_source`) and `src/components/media/image-loader.ts` picks
the smallest rendition that covers the requested width. Credits sit next to each URL (`*_image_credit`).

The shared library lives in the film workspace, `E:\gothere-film\library`: `library.json` and `LIBRARY.md` (ids,
sources, creators, licence, focus), `originals/` (full-quality downloads for the film, git-ignored) and `stills/`
(masters). `npm run library:pick` and `npm run library:web` there re-download and regenerate everything. The
Pixabay API key stays in that workspace's git-ignored `.env.local`.

| Used for | Slot | Pixabay | Creator |
| --- | --- | --- | --- |
| Halcyon Shore 2027 (hero, featured) | `halcyon-shore-2027` | [3387324](https://pixabay.com/photos/concert-live-audience-people-crowd-3387324/) | [thekaleidoscope](https://pixabay.com/users/thekaleidoscope-8956502/) |
| Sunset Sessions on the Pier | `sunset-sessions-pier` | [6921082](https://pixabay.com/photos/sea-sunset-overwater-boardwalk-6921082/) | [11514282](https://pixabay.com/users/11514282-11514282/) |
| Sunrise Yoga on the Dunes | `sunrise-dune-yoga` | [1835213](https://pixabay.com/photos/beach-yoga-sunset-silhouette-1835213/) | [Pexels](https://pixabay.com/users/Pexels-2286921/) |
| Backstage: From Sketch to Main Stage | `producer-talk-backstage` | [865173](https://pixabay.com/photos/dj-artist-musician-technician-865173/) | [picjumbo_com](https://pixabay.com/users/picjumbo_com-2130229/) |
| Chef’s Table: Black Sea Kitchen | `black-sea-chefs-table` | [1852926](https://pixabay.com/photos/celebration-champagne-glasses-pour-1852926/) | [Pexels](https://pixabay.com/users/Pexels-2286921/) |
| Blue Hour Jazz Nights (hero) | `blue-hour-jazz-nights-2027` | [619259](https://pixabay.com/photos/ensemble-music-played-saxophone-619259/) | [yunje5054](https://pixabay.com/users/yunje5054-741825/) |
| Late Set: Trumpet & Trio | `late-set-trumpet-trio` | [4401522](https://pixabay.com/photos/trumpet-music-jazz-instrument-4401522/) | [Domebil](https://pixabay.com/users/Domebil-13060081/) |
| Afterglow Rooftop Sessions (hero) | `afterglow-rooftop-sessions-2027` | [4332215](https://pixabay.com/photos/silhouette-shadow-person-night-4332215/) | [ANTHR_Photoblog](https://pixabay.com/users/ANTHR_Photoblog-13017730/) |
| Golden Hour Aperitivo | `golden-hour-aperitivo` | [4288600](https://pixabay.com/photos/drink-cocktail-summer-holiday-4288600/) | [Engin_Akyurt](https://pixabay.com/users/Engin_Akyurt-3656355/) |
| Echo Valley Sessions (hero) | `echo-valley-sessions-2027` | [346849](https://pixabay.com/photos/luminous-garland-garland-of-lights-346849/) | [ivandequito](https://pixabay.com/users/ivandequito-257632/) |
| Ridge Hike at Golden Hour | `valley-ridge-hike` | [5649828](https://pixabay.com/photos/mountaineers-mountains-trail-5649828/) | [zapCulture](https://pixabay.com/users/zapCulture-17422764/) |
| Lumen Nights: Winter Edition (hero) | `lumen-nights-winter-2027` | [6876569](https://pixabay.com/photos/fairy-lights-christmas-lights-6876569/) | [Surprising_Media](https://pixabay.com/users/Surprising_Media-11873433/) |
| Signal/Noise Weekender (hero) | `signal-noise-weekender-2027` | [1850022](https://pixabay.com/photos/audience-band-concert-celebration-1850022/) | [Pexels](https://pixabay.com/users/Pexels-2286921/) |
| Modular Synth Workshop | `modular-synth-workshop` | [2479008](https://pixabay.com/photos/synthesizer-moog-modular-electric-2479008/) | [yannickmcosta](https://pixabay.com/users/yannickmcosta-2091776/) |
| Sign-in / sign-up panel | `auth-panel` | [1056764](https://pixabay.com/photos/crowd-concert-music-festival-party-1056764/) | [Activedia](https://pixabay.com/users/Activedia-665768/) |

The Open Graph image reuses the Halcyon Shore photograph.

## Fonts

Space Grotesk, Geist and Geist Mono via `next/font/google` (SIL Open Font License), self-hosted at build time.

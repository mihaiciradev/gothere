ALTER TABLE "events" DROP CONSTRAINT "events_hero_image_https";--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_hero_image_source" CHECK ("events"."hero_image_url" IS NULL OR "events"."hero_image_url" LIKE 'https://%' OR "events"."hero_image_url" ~ '^/media/[a-z0-9-]+\.webp$');
-- Media moved from hotlinked Unsplash URLs to the self-hosted library (public/media). Presentation only; also
-- updates experiences an agent copied from seeded ones. Re-seeding sets the same values.
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/halcyon-shore-2027.webp', "hero_image_credit" = 'Photo: thekaleidoscope / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1705852971897-36ed5c9b02b1';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/halcyon-shore-2027.webp', "image_credit" = 'Photo: thekaleidoscope / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1705852971897-36ed5c9b02b1';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/sunset-sessions-pier.webp', "hero_image_credit" = 'Photo: Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1696526290028-83653c91fb16';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/sunset-sessions-pier.webp', "image_credit" = 'Photo: Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1696526290028-83653c91fb16';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/sunrise-dune-yoga.webp', "hero_image_credit" = 'Photo: Pexels / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1649874818787-d654d65a670f';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/sunrise-dune-yoga.webp', "image_credit" = 'Photo: Pexels / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1649874818787-d654d65a670f';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/producer-talk-backstage.webp', "hero_image_credit" = 'Photo: picjumbo_com / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/producer-talk-backstage.webp', "image_credit" = 'Photo: picjumbo_com / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/black-sea-chefs-table.webp', "hero_image_credit" = 'Photo: Pexels / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1750271328328-64ebf9c6e0b0';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/black-sea-chefs-table.webp', "image_credit" = 'Photo: Pexels / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1750271328328-64ebf9c6e0b0';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/blue-hour-jazz-nights-2027.webp', "hero_image_credit" = 'Photo: yunje5054 / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1776477073641-783c11379be7';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/blue-hour-jazz-nights-2027.webp', "image_credit" = 'Photo: yunje5054 / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1776477073641-783c11379be7';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/late-set-trumpet-trio.webp', "hero_image_credit" = 'Photo: Domebil / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1511192336575-5a79af67a629';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/late-set-trumpet-trio.webp', "image_credit" = 'Photo: Domebil / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1511192336575-5a79af67a629';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/afterglow-rooftop-sessions-2027.webp', "hero_image_credit" = 'Photo: ANTHR_Photoblog / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1758272133693-d2124dbe00de';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/afterglow-rooftop-sessions-2027.webp', "image_credit" = 'Photo: ANTHR_Photoblog / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1758272133693-d2124dbe00de';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/golden-hour-aperitivo.webp', "hero_image_credit" = 'Photo: Engin_Akyurt / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1485872299829-c673f5194813';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/golden-hour-aperitivo.webp', "image_credit" = 'Photo: Engin_Akyurt / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1485872299829-c673f5194813';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/echo-valley-sessions-2027.webp', "hero_image_credit" = 'Photo: ivandequito / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1598148678545-d4c563da3d0a';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/echo-valley-sessions-2027.webp', "image_credit" = 'Photo: ivandequito / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1598148678545-d4c563da3d0a';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/valley-ridge-hike.webp', "hero_image_credit" = 'Photo: zapCulture / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1786476126300-18f4a30df025';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/valley-ridge-hike.webp', "image_credit" = 'Photo: zapCulture / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1786476126300-18f4a30df025';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/lumen-nights-winter-2027.webp', "hero_image_credit" = 'Photo: Surprising_Media / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1769897781930-2055fce6ea91';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/lumen-nights-winter-2027.webp', "image_credit" = 'Photo: Surprising_Media / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1769897781930-2055fce6ea91';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/signal-noise-weekender-2027.webp', "hero_image_credit" = 'Photo: Pexels / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1566737236500-c8ac43014a67';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/signal-noise-weekender-2027.webp', "image_credit" = 'Photo: Pexels / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1566737236500-c8ac43014a67';
--> statement-breakpoint
UPDATE "events" SET "hero_image_url" = '/media/modular-synth-workshop.webp', "hero_image_credit" = 'Photo: yannickmcosta / Pixabay' WHERE "hero_image_url" = 'https://images.unsplash.com/photo-1594623930572-300a3011d9ae';
--> statement-breakpoint
UPDATE "experiences" SET "image_url" = '/media/modular-synth-workshop.webp', "image_credit" = 'Photo: yannickmcosta / Pixabay' WHERE "image_url" = 'https://images.unsplash.com/photo-1594623930572-300a3011d9ae';

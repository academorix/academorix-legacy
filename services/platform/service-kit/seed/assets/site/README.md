# Website pictures of the demo academies

The pictures the website step (`services/platform/identity/tenancy/src/database/seeders/dev-seed-website.seeder.ts`, specs in
`../../site-world.ts`) uploads to the demo academies' websites, through the files service, as the
academy would. Seed data only: never shipped to an app or a public bucket by hand.

**Source and licence.** Every file is a generated, photorealistic picture of a **fictional** cast
from the Academorix design photo set (`academorix-sites-design/photos`, `CAST.md`,
`library.json`: "Real-looking fictional people", no real person, no real academy, club or
sportswear brand, no readable marks). Made for Academorix; no third-party licence applies. Resized
to WebP for the seed (`cwebp`, metadata stripped).

| File | Source | What it shows | Declared on the site as |
| --- | --- | --- | --- |
| `hero-warm-up.webp` | img-004 | A boy dribbles a football between cones, a coach and players behind | athletes (tagged: a demo athlete with photo consent) |
| `football-drill.webp` | img-008 | Girls and boys in a passing drill on a sunlit pitch | athletes (two tagged) |
| `tennis-forehand.webp` | img-016 | A boy plays a forehand on a hard court | athletes (one tagged) |
| `karate-stance.webp` | img-020 | A girl holds a karate stance in a dojo | athletes (one tagged) |
| `coach-omar.webp` | img-037 | Head football coach portrait | staff (official photo, Elite) |
| `coach-lina.webp` | img-039 | Swimming coach portrait | staff (official photo, Elite) |
| `coach-daniel.webp` | img-065 | Football and tennis coach portrait | staff (official photo, Elite and Ace) |
| `coach-priya.webp` | img-068 | Swimming coach portrait | staff (official photo, Elite) |
| `coach-yusuf.webp` | img-067 | Karate coach portrait | staff (official photo, Elite) |
| `coach-tariq.webp` | img-069 | Early-years football coach portrait | staff (official photo, Elite) |
| `coach-faisal.webp` | img-057 | Tennis head coach portrait | staff (official photo, Ace) |
| `coach-hana.webp` | img-064 | Swimming coach portrait | staff (official photo, Dunes) |
| `coach-maya.webp` | img-066 | Tennis coach portrait | staff (official photo, Dunes) |

Children appear only in pictures declared `athletes` with every child tagged as a demo athlete
whose guardians said yes to photos (people's answer and the Consent Centre's), so the site's photo
rule decides as it does for a real academy. Alt text describes the scene and never names a child.

# Ready-made athlete characters: the file pack

Keyed by `characters.ts` (`@academorix/brand/characters`). Do not rename, add or remove a file
by hand: copy the design lane's product pack (`imagery/cast-v2/product-pack/`) over this folder
as is, once its `manifest.json` says `"count": 32`.

```
full/<id>.webp        768 x 1152, transparent  player card, large places
head/<id>.webp        512 x 512, transparent   avatars from 64 px
head/<id>@256.webp    256 x 256, transparent   list rows, chips, small avatars
manifest.json         count, and per character id, sport, ageBand, alt
```

`<id>` is one of `CHARACTER_IDS` (append-only). `parseCharacterManifest()` must accept the
manifest and `missingCharacterFiles()` must answer nothing before a renderer reads the pack.
The pack's `contact.jpg` (review sheet) and the demo-kit boards (`clean/char-*.png`, lime trim
and a demo crest) are never copied here.

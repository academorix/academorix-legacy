# Desktop app assets

Files only the desktop app loads (never the web console's first load).

- `opening.m4a` and `opening.ogg`: the first-run opening's sound, approved by the owner
  (2026-11-11; generated for this product). The same recording in both formats: AAC in MPEG-4
  (96 kbps, 44.1 kHz) and Opus in Ogg (80 kbps, 48 kHz), 3.2 seconds with a half-second fade out,
  lowered 4.3 dB from the master so its peak sits at -4.3 dBTP (about -20 LUFS): present, not
  startling, at a normal laptop volume. The welcome plays the first one the webview can play.
  Made from the 4-second master with:

  ```bash
  ffmpeg -i master.mp3 -t 3.2 -af "volume=-4.3dB,afade=t=out:st=2.7:d=0.5" -ar 44100 -c:a aac -b:a 96k -movflags +faststart opening.m4a
  ffmpeg -i master.mp3 -t 3.2 -af "volume=-4.3dB,afade=t=out:st=2.7:d=0.5" -ar 48000 -c:a libopus -b:a 80k opening.ogg
  ```

  The recording's strong strike begins 0.27 s in and rings out for about two seconds. The opening
  plays the buffer from that point (`HIT_OFFSET_S` in `lib/opening-audio.ts`) at the instant the
  mark lands; the ticks on the pictogram cuts before it are synthesised in code, not a file. Replace both
  files together; without them the opening is silent (they are found with a glob, so a missing file
  is not an error).

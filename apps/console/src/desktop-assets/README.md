# Desktop app assets

Files only the desktop app loads (never the web console's first load).

- `opening.m4a` and `opening.ogg`: the first-run opening's sound, the same 4 to 5 second recording
  in both formats (AAC in MPEG-4, and Ogg Vorbis; 44.1 kHz, about 96 kbps, mono or stereo, under
  roughly 80 KB each, peaks below -3 dBFS). The welcome plays the first one the webview can play.
  While neither file is here the opening is silent: `desktop-welcome.tsx` finds them with a glob,
  so a missing file is not an error. The owner approves the recording before it is committed.

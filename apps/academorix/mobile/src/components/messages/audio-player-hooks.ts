import type { AudioModule } from "@/src/functions/voice.function";

/*
 * The player hooks of `expo-audio`, which is loaded lazily (src/functions/voice.function.ts). A hook must be the same
 * function on every render, so it cannot be read off a prop: the loaded module is remembered here,
 * once, when the member first presses Play (before any player is mounted), and these hooks call
 * into it. There is only ever one module, so the choice of hook is fixed for the app's life.
 */
let loaded: AudioModule | null = null;

/** Remember the loaded audio module; call it from an event handler before a player is rendered. */
export function rememberAudio(audio: AudioModule): void {
  loaded = audio;
}

const NOT_REMEMBERED = "The audio module was not remembered before the player mounted.";

type Player = ReturnType<AudioModule["useAudioPlayer"]>;

/** `useAudioPlayer` of the remembered module. */
export function useRememberedAudioPlayer(url: string): Player {
  if (!loaded) throw new Error(NOT_REMEMBERED);
  return loaded.useAudioPlayer(url);
}

/** `useAudioPlayerStatus` of the remembered module. */
export function useRememberedAudioPlayerStatus(
  player: Player,
): ReturnType<AudioModule["useAudioPlayerStatus"]> {
  if (!loaded) throw new Error(NOT_REMEMBERED);
  return loaded.useAudioPlayerStatus(player);
}

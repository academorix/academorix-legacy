import * as SecureStore from "expo-secure-store";

/*
 * A phone on a tripod (ACA-2830, Cameras 1): the phone's camera credential, the only thing that lets this phone act as
 * one academy's camera. It comes once from `pairPhone`, lives in the device's secure store (never AsyncStorage, a log,
 * analytics or a URL) and goes on "Stop using this phone as a camera", when the server refuses it (the camera was
 * removed in the console) and on every session reset (sign-out, sign-in, an academy switch): a phone handed to someone
 * else is never still a camera. Kept apart from the screen so the session reset can drop it without its UI.
 */

export const CAMERA_CREDENTIAL_KEY = "academorix.camera.credential";

/** The stored credential, or null (none, or the secure store could not be read). */
export async function cameraCredential(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(CAMERA_CREDENTIAL_KEY);
  } catch {
    return null;
  }
}

/** Keep the credential `pairPhone` answered (once). */
export async function keepCameraCredential(credential: string): Promise<void> {
  await SecureStore.setItemAsync(CAMERA_CREDENTIAL_KEY, credential);
}

/** Forget the credential: the phone is no longer a camera here. Failures are ignored. */
export async function forgetCameraCredential(): Promise<void> {
  await SecureStore.deleteItemAsync(CAMERA_CREDENTIAL_KEY).catch(() => undefined);
}

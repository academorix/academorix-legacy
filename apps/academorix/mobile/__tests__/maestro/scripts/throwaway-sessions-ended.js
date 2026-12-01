// ACA-278. After "Delete account": the server ended every session of the account, so the session
// the sign-up step made (throwaway-accept.js) is refused too, not only the app's own.
// env: API_URL.
const me = http.get(API_URL + "/identity/me", {
  headers: { Authorization: "Bearer " + output.throwaway.guardianToken },
});
if (me.status !== 401)
  throw new Error(
    "a session of the deleted account still works (HTTP " + me.status + ", expected 401)",
  );

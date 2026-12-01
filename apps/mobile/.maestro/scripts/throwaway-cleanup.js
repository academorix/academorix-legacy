// ACA-278 (onFlowComplete, pass or fail): the front desk removes the throwaway guardian from the
// athlete again, so staging's demo family is left as it was. The account itself stays marked for
// deletion and the hourly erase job removes it within 30 days. Never fails the flow: a refusal is
// printed with its status only.
// env: API_URL.
const t = output.throwaway;
if (t && t.staffToken && t.athleteId && t.guardianUserId) {
  const res = http.request(
    API_URL + "/people/athletes/" + t.athleteId + "/guardians/" + t.guardianUserId,
    {
      method: "DELETE",
      headers: {
        Authorization: "Bearer " + t.staffToken,
        "Idempotency-Key":
          "e2e-aca278-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10),
      },
    },
  );
  if (res.status !== 200)
    console.log("cleanup: removing the throwaway guardian answered HTTP " + res.status);
}

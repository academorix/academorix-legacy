> Archived 2026-11-17. One-off Linear import prompt, run in October 2026; not reusable (replaced by the ACA issues in Linear and `REMAINING-TASKS.md`).

Set up the Linear workspace "figentra" for Academorix project management, using the Linear MCP tools. Work idempotently: before creating anything, look it up and reuse what exists. Never delete anything.

Input: /Users/akouta/Projects/linear-import/academorix-remaining.csv has 289 rows with the columns Title, Description, Status, Priority, Labels and Project. Each Title starts with the task id in brackets, e.g. "[2.6] …".

1. **Teams:** find the team Academorix (key ACA) and the team Figentra. Don't create teams.
2. **Workflow states on ACA:** make sure Backlog, Todo, In Progress, In Review, Done and Canceled exist. Add "Blocked" (started type, if the API allows) if missing.
3. **Labels on the ACA team:** create every label used in the CSV's Labels column that doesn't exist yet. Also create the area labels backend, console, mobile, web, infra and docs.
4. **Projects:** create one project per distinct value of the Project column, on team ACA. Projects whose name contains "UAE PASS" or "Identity verification" also get the Figentra team, if the tool supports more than one team.
5. **Initiatives, if the tools support them:**
   - "v1.0 launch hardening" — sections 0, 1, 5, 6, 7, 18 and 19.
   - "v1.1" — sections 3, 4, 12 and 15.
   - "UAE PASS" — section 16.
   - "KYC / KYB" — section 17.
   - "Messaging & comms" — sections 11 and 13.
   - "Platform & API" — sections 2, 9, 10 and 14.

   Link each project to its initiative.
6. **Issues:** for every CSV row, search ACA for an existing issue whose title starts with the same "[id]". Create it only if none exists. Set:
   - title, description, priority (Urgent, High, Medium, Low or No priority), state (the Status column), labels and project;
   - for rows labelled `owner-action`, the assignee is the authenticated user (me).

   Go in batches and keep going until all 289 are done.
7. **Mapping file:** write /Users/akouta/Projects/linear-import/mapping.csv with the columns task_id, linear_identifier and url, one row per issue, created or found.

Finish by printing:
- the number of issues created and the number already existing;
- the projects and initiatives created;
- any errors, with the task ids.

# Academorix console: staff guide for the Oryx pilot

Version 0.2, 24 Nov 2026: corrected against the code fact-check of the same date.

This guide describes the web console as it works on 24 November 2026 (origin/main, commit 5a3dbc29f6). Words in **bold** are the exact words on the screen. You only see the menu items your role may use.

Never send a child's medical or safeguarding details by message or screenshot.

> **Not available yet**
>
> You may look for these. You will not find them at the start of the pilot.
>
> - Refunds in the system. The academy handles refunds outside the system (see section 7).
> - Expense claims.
> - Two-way messages. Announcements are one way.
> - Creating fee plans or packs. The academy's plans and packs are set up for it at the start.
> - Charging pay-as-you-go sessions automatically from attendance. You charge them by raising an invoice (see section 7).
> - **Take payment** on **Reception**. It opens a screen that is switched off. Record payments in **Finance** > **Invoices**.
> - The AI assistant.
> - A head coach at **Reception** in the console.

---

## 1. Sign in and first set-up

**What it is for:** to get in and finish set-up before families are invited.

**Who can do it:** every staff role can sign in (Owner, Admin, Branch manager, Front desk, Finance, Medical staff, Coach). Set-up needs an Owner or an Admin.

**Steps**

1. Open `[Oryx to fill: your academy's console address]`.
2. With an invitation email: open its link, choose **Sign in to accept** (or **Create an account**), then **Accept invitation**. Use the email address the invitation went to.
3. Otherwise enter your **Work email** and choose **Continue**.
4. Enter your **Password** and choose **Sign in**. Or choose **Email me a link** (it works once, for 15 minutes). Or choose **Use a passkey**.
5. If asked for a code, enter it and choose **Verify**.
6. On **Overview**, a banner may say your academy is not live. Choose **Review checklist** to open **Go live**.
7. Finish the required steps: **Company details**, **Academy profile and branding**, **Choose a plan**, **Add your first team** and **Remove sample data**. For the team, open **Teams** > **Teams** > **Add team**. For sample data, use **Remove sample data** in the banner. **Invite a coach**, **Add athletes** and **Invite families** are optional. If your academy takes no card payments, the Stripe steps are not required.
8. Choose **Go live**.

**What you should see:** **Your academy is live**. Until then nothing reaches families, and family invites are held.

**If it goes wrong:** for "That email and password don't match", choose **Forgot password?**. For "This invitation can't be accepted", ask your admin for a new invitation.

---

## 2. People: athletes, guardians and staff

**What it is for:** to keep the list of who is in the academy.

**Who can do it:** Owner, Admin and Front desk register and import athletes and manage guardians. A Branch manager cannot register or import athletes. Owner and Admin invite staff.

**Steps: one athlete**

1. Open **People** > **Athletes** > **Register athlete**.
2. Go through the steps **Athlete**, **Guardians & consents**, **Documents**, **Enrolment** and **Membership & first invoice**. Don't type medical details into Medical notes; record them on the child's medical card.
3. On the last step choose **Register athlete**. A faster way is **Quick add** (one **Guardian email**, then **Add and invite**).

**Steps: import and check**

1. On **Athletes**, choose **Import CSV**.
2. **Upload**: choose **Download template**, fill it in (up to 500 rows), then **Choose CSV file**.
3. **Map**: match each field to a column. **First name**, **Last name**, **Date of birth** and **Gender** are required.
4. **Validate**: nothing is saved yet. Read **Rows**, **Ready** and **With errors**. Use **Quick fixes**, or **Download error file** and correct your file.
5. **Confirm**: check the counts. Tick **Hold family invite emails** if you want to check first. Choose **Import**, then **Finish**.
6. Search **Athletes** for two or three names. Check team and guardian.

Also: **Families & guardians** has **Link a guardian** and **Import CSV**. **Staff** has **Invite staff** (**Email addresses**, **Role**, **Send invite**).

**What you should see:** "athletes imported". Held invites show under **Family invites waiting**. Choose **Send invites now** or go live.

**If it goes wrong:** rows with errors are skipped, not saved. Fix the file and import again.

---

## 3. Sessions and registers

**What it is for:** to plan sessions and find each register.

**Who can do it:** Owner, Admin and Branch manager change the schedule. Other roles see **View only**.

**Steps**

1. Open **Schedule** > **Calendar** > **New session**.
2. Set **Type** to **Training**. Add a **Title**, the team, **Venue / resource** and **Coaches**.
3. Under **When & repeat** set **First session**, **Length (minutes)** and **Repeats**.
4. Choose **Check**. Fix any blocked session. Choose **Create sessions**.
5. Later, open **Attendance** > **Registers**. Filter by date, team or status. Choose **Open register**.

**What you should see:** "sessions created". Families see the **Title** and **Notes for families** in the app.

**If it goes wrong:** "sessions can't be booked" means a clash. Change the time, venue or coach and choose **Check** again.

---

## 4. Taking attendance

**What it is for:** to record who came to each session.

**Who can do it:** Coach (own teams), Head coach, Owner and Admin take attendance. A head coach or manager confirms the register. When an assistant coach submits, the register waits for a head coach or manager to confirm it. Head coach, Owner and Admin can correct a mark after it is submitted. A coach cannot.

**Steps**

1. Open **Attendance** > **Registers** and choose **Open register**.
2. For each athlete choose **Present**, **Late**, **Absent** or **Excused**.
3. Choose **Save draft** to stop. Choose **Submit register** when done.
4. A head coach or manager chooses **Confirm and lock**, or **Send back** with a note. An assistant's submit waits for them.
5. To fix a mark after submitting, choose **Correct** on that row and give a reason.

The register closes for coaches 24 hours after the session starts. After that, a manager can still correct it.

**What you should see:** "Register submitted".

**If it goes wrong:** "This register was submitted. Ask an admin to reopen it for changes."

---

## 5. Front desk: check-in and pickup

**What it is for:** to check athletes in and release each child to an allowed person.

**Who can do it:** in the console, Front desk, Branch manager, Owner and Admin. A Head coach has no access to **Reception** in the console. A Head coach checks in and releases from the phone app.

**Steps: check-in**

1. Open **Front desk** > **Reception**.
2. For one athlete choose **Arrived** or **Check in**. For a whole session choose **Check in all**.
3. For someone not listed, use **Find a walk-in**.

**Steps: pickup**

1. On the athlete's row choose **Pickup**. To start from a code, choose **Verify a pickup code**.
2. Under **How are they collecting?** choose **From the list**, **Pickup code** or **Not on the list**. **From the list** shows only when you start from an athlete's row.
3. Guardians: choose them from the list and check their face against the photo. Anyone else: they must give today's pickup code. Not on the list, or no code: don't release; the pickup lead is alerted.
4. For a code, type the 6-digit code (or **Scan with camera**) and choose **Verify**.

Guardians add pickup people in the phone app and issue the one-time codes for anyone who is not a guardian. Rules are in **Health & safeguarding** > **Ratios & pickup**.

**What you should see:** "Released", or "Blocked — keep the child with staff".

**If it goes wrong:** keep the child with staff and call the guardian.

---

## 6. Announcements (one way, to families)

**What it is for:** to tell families something. They cannot reply in the app.

**Who can do it:** Owner, Admin and Branch manager.

**Steps**

1. Open **Communication** > **Announcements** > **Send announcement**.
2. Under **Audience**, **Who** with none selected means everyone. Narrow it with **Where** or **Teams**.
3. Under **Channels**, **In-app** is always on. Switch on **Push notification** or **Email**.
4. Write a **Title** and a **Message**. You can choose **Pin to the top of Announcements**.
5. Choose **Now** or **At a set time**, then **Send**.

**What you should see:** "Announcement sent" or "Announcement scheduled", with the number of recipients.

**If it goes wrong:** "Nobody matches this audience". Widen **Who**, **Where** or **Teams**.

---

## 7. Fees and payments

**What it is for:** to set prices and record money received at the desk or by bank transfer.

**Who can do it:** prices: Owner, Admin, Finance. Issuing an invoice and recording a payment: Owner, Admin, Finance. Voiding an invoice: Owner, Admin, Finance. Front desk and Branch manager cannot open **Finance** today. Ask an Owner, Admin or Finance colleague to record the payment. From the next update, Front desk and Branch manager can also record a payment.

**Steps: prices**

1. Open **Finance** > **Pricing**: **Membership plans**, **Session packs**, **Pay-as-you-go rates**.
2. On the row of a plan, pack or rate, choose **Schedule a new price**. Set **Effective from** and **Price (before VAT)**.
3. For a new pay-as-you-go price choose **Add a rate**, enter a **Name**, then schedule its price. A rate is a price on your list. It does not charge anyone by itself.

4. To add a membership plan, choose **New plan** on the **Membership plans** card. Enter a **Plan name**, how it is **Billed** (every month, term or year), the **Price (before VAT)** and a **Description**, then choose **New plan**. It joins your price list at once and can be chosen for a member.
5. To add a session pack, choose **New pack** on the **Session packs** card. Enter a **Pack name**, the **Sessions in the pack**, the **Price (before VAT)** and a **Description**, then choose **New pack**. It goes on sale at that price.

Owner, Admin and Finance can add plans and packs. To change the price of one later, use **Schedule a new price**. A pack's validity in days is set the same way, in its price version.

**Steps: charge a pay-as-you-go session**

Nothing is charged automatically from attendance at the start. A pay-as-you-go session is charged by raising an invoice.

1. Open **Finance** > **Invoices** and choose **New invoice**. Raise one invoice for a session, or one for a month.
2. Choose **Issue invoice**.

**Steps: record a payment**

1. Open **Finance** > **Invoices**. For a one-off charge choose **New invoice**, then **Issue invoice**.
2. On the invoice choose **Record payment**.
3. Choose **Cash** or **Bank transfer**. Enter **Amount received** and **Receipt number** (cash) or **Transfer reference** (transfer). A reference is required. Choose **Record payment**.

**Refunds:** the academy handles refunds outside the system for now. There is no refund screen. If you give money back, do it the way your academy has agreed. Keep a record of each refund the way your academy agreed. A paid invoice cannot be voided. For a refund question, ask `[Oryx to fill: your academy admin]`.

**Expense claims:** this screen is switched off in this pilot, so there are no steps.

**Cash and the till:** cash you record on an invoice does not appear in the **Reception** till (**Cash taken**, **Expected in drawer**). Reconcile cash from the invoice list in **Finance** > **Invoices**.

**What you should see:** "Payment recorded on" the invoice number. The family sees the invoice update.

**If it goes wrong:** "More than the amount due" means the amount is too high.

---

## 8. Safety basics

**What it is for:** to protect children and act fast.

**Medical card: where and who.** Owner, Admin, Branch manager and Medical staff can open **Health & safeguarding** > **Medical & clearances**. Full profiles are for Medical staff. Other roles have no medical page in the console. A coach sees a child's card only while on duty: assigned to a session with that child, from 30 minutes before to 30 minutes after the session. In the console, open the session's register (**Attendance** > **Registers**, or **Attendance to take** on your dashboard) and choose **Medical card** on the child's row. In the phone app, use the session's safety screen. Outside that time the card shows **Locked** and says when it opens. If the guardian has not agreed to Medical sharing, you see allergies and emergency contacts only, with a note that the rest is not shared. Guardians see their child's card. Every read is logged and guardians can see it.

**Raise a safeguarding concern**

1. Today, how you start depends on your role.
   - Coach: choose **Raise a concern** on your dashboard.
   - Front desk, Finance and Medical staff: add `/health/safeguarding` to the end of your console address. The page shows **Raise a concern**.
   - Owner, Admin and Branch manager: the button is not there yet. Tell your designated safeguarding lead in person or by phone. Do not send details by message or screenshot.
2. Search the athlete. Answer **What is it about?** and **How urgent?**. Write **What happened**.
3. Choose **Send to the DSL**.

From the next update, owners, admins and branch managers can also use **Raise a concern**.

You will not see the case afterwards. That is by design. If a child is in immediate danger, call the emergency services first. Your safeguarding lead is `[Oryx to fill: name and contact of your designated safeguarding lead]`.

**Send an emergency alert (Owner, Admin, Branch manager)**

1. Open **Health & safeguarding** > **Emergency alerts** > **New alert**.
2. Choose the **Kind**. Write a **Title** and a **Message**.
3. Choose the **Affected sessions**. Switch on **Also cancel these sessions** if needed.
4. Choose **Send alert**. Watch the roll-call: **Safe**, **Needs help**, **Waiting**.

**What you should see:** "Alert sent". Guardians and staff answer in the app.

**If it goes wrong:** "Some recipients are still waiting". Open the alert and choose **Send to the rest**.

---

## 9. Where to get help

**What it is for:** to reach Academorix when something does not work.

**Who can do it:** every signed-in person.

**Steps**

1. Choose **Open help**. **Help & support** opens.
2. Choose **Contact support**.
3. Choose **What is it about?**, write a **Message** (at least 10 characters), choose **Send to support**.

**What you should see:** "Sent. Your request number is" a number. Replies come by email, and under **My requests**.

**If it goes wrong:** write to `[Academorix support contact to fill]`. For people or fee questions ask `[Oryx to fill: your academy admin]`.

No screenshot is attached unless you add one. Never attach one of a medical or safeguarding page.

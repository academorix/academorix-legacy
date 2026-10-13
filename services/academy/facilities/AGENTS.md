# facilities — agent notes

- Resources and sessions are scheduling's. Never write them here: call `updateResource` /
  `subdivideResource`, read `occupancy`.
- Every booking goes through `checkBooking` (the same conflict engine as sessions) inside the
  tenant advisory lock; publish `facility-occupancy-changed` after every booking / block change.
- A quote is frozen on the booking when it's made; never rewrite it.
- Money is commerce's: a member hire is `pending_payment` until commerce confirms; a paid hire
  can't be cancelled here until it's refunded from its order.
- Blocks are never deleted (`removed_at`).

## PII

| Data                              | Table                                  | Class    | Notes                                                   |
| --------------------------------- | -------------------------------------- | -------- | ------------------------------------------------------- |
| External hirer name, email, phone | `facility_bookings`                    | pii      | external hires only; shown to `facilities.view` holders |
| Member hirer name + user id       | `facility_bookings`                    | pii      | the member sees their own; staff with `facilities.view` |
| Booking / block creator ids       | `facility_bookings`, `facility_blocks` | internal | user ids only                                           |

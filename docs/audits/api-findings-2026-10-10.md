# API e2e findings

Total 115: 36 server errors (5xx), 3 tenant isolation, 74 wrong status, 2 schema gaps

## attendance

### Tenant isolation (1)

- **GET /attendance/athletes/:athleteId** [cross-tenant, tenant-b-owner] another academy read tenant A's record
  - status 200, trace `ge1h3baeb90mqkd5ugl9rlts5c`, source `services/attendance/api.ts:508`
  - request: `{"query":{},"headers":{}}`
  - response: `{"athleteId":"ath_01m43c4dv8epkrv8kzrcyh4t4z","counts":{"absent":0,"excused":0,"late":0,"present":0},"rate":null}`

### Wrong status (1)

- **POST /schedule/sessions** [scenario, owner] create session 2026-10-10T19:16: expected 2xx
  - status 412 `failed_precondition`, trace `k2apfmkgrkfp1lvsnapfd98bjo`, source `?`
  - request: `{}`
  - response: `{"code":"failed_precondition","message":"1 session can't be booked — A session with athletes needs at least one coach","details":null,"internal_message":null}`

## audit

### Server errors (5xx) (1)

- **GET /audit/log** [scenario, owner] invalid cursor: expected a 4xx with an error code
  - status 500 `internal`, trace `knebcr07emuh7243s0lrr12u50`, source `?`
  - request: `{}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid audit cursor"}`

### Tenant isolation (1)

- **GET /audit/log** [scenario, admin] admin: a special value is masked and carries no before/after (event aud_01m4k59b1fe7rvdpjd41ztw2pz, field type)
  - status 200, trace `ang3to11q4n7dmr0qjncqqdsa0`, source `?`
  - request: `{}`
  - response: `{"items":[{"action":"resource.saved","actor":{"name":"Reem Aziz","onBehalfOf":null,"personId":"per_01m43c4aq5egkarttdb57d8619","role":"owner","userId":"usr_01m43c4aq3e1vs2f6j6ms1dnmy"},"changes":[{"after":"e2e-att-court-1be115b1","class":"public","field":"name","masked":false}],"contentDigest":"c1fb`

### Wrong status (9)

- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetType: bad id not-an-id)
  - status 200, trace `a53s7ebbov1f483r4u9fihqnhg`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"00000000-0000-7000-8000-000000000001","targetType":"not-an-id","canReveal":{"pii":true,"special":true}}`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetType: bad id ../../etc/pa)
  - status 200, trace `471m4pdhmha286amju4851hkbk`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"00000000-0000-7000-8000-000000000001","targetType":"../../etc/passwd","canReveal":{"pii":true,"special":true}}`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetType: bad id %00)
  - status 200, trace `kfldt60slekf8o4qikv0oa55g8`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"00000000-0000-7000-8000-000000000001","targetType":"%00","canReveal":{"pii":true,"special":true}}`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetType: bad id 000000000000)
  - status 200, trace `6b756eujs5om809vd70s5efom4`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"00000000-0000-7000-8000-000000000001","targetType":"00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetId: bad id not-an-id)
  - status 200, trace `6tv1mg5mbcodl1j9ihre6tsq0k`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"not-an-id","targetType":"e2e","canReveal":{"pii":true,"special":true}}`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetId: bad id ../../etc/pa)
  - status 200, trace `e7hganqfpu87m0gbqakjcakhto`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"../../etc/passwd","targetType":"e2e","canReveal":{"pii":true,"special":true}}`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetId: bad id %00)
  - status 200, trace `o48nibu1puie0mn4bad9b2m470`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"%00","targetType":"e2e","canReveal":{"pii":true,"special":true}}`
- **GET /audit/history/:targetType/:targetId** [malformed, owner] accepted invalid input (targetId: bad id 000000000000)
  - status 200, trace `orkjrtkvgkqodc6ea9qtjlh60c`, source `services/audit/api.ts:137`
  - request: `{"query":{},"headers":{}}`
  - response: `{"items":[],"chain":{"broken":null,"checkedAt":"2026-10-10T15:03:43.656Z","count":4523,"headHash":"dd8c…","headSeq":4523,"ok":true},"targetId":"000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000`
- **POST /audit/reveal** [scenario, owner] reveal an unknown event: expected 404
  - status 400 `invalid_argument`, trace `47i00f311vrtluigas9f6ebelc`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Expected a auditEvent id (aud_…)","details":null,"internal_message":null}`

## commerce

### Server errors (5xx) (6)

- **POST /commerce/admin/cases** [scenario, finance] server error 500 on POST /commerce/admin/cases
  - status 500 `internal`, trace `5lv2l2j0g5e6lht5rjhob3iof4`, source `?`
  - request: `{"body":{"payerUserId":"usr_01m43c4aajeakvvp9jgz6jbbkz","category":"billing","subject":"Valid subject","description":"A long enough description.","priority":"urgent"}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /commerce/admin/discounts** [valid, owner] server error on a schema-valid request
  - status 500 `internal`, trace `fgs3tvqjjbcuabgtma1vmj4khk`, source `services/commerce/api-admin.ts:1301`
  - request: `{"query":{},"body":{"name":"e2e","code":"e2e","kind":"percent","value":1,"currency":"e2e","appliesTo":["e2e"],"validFrom":"e2e","validUntil":"e2e","maxRedemptions":1,"perPayerLimit":1,"minSubtotalMinor":1,"active":false},"headers":{"Idempotency-Key":"8bee78ba-ebe2-4d49-8d87-034c9b68a24c"}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"insert into \"discounts\" (\"id\", \"tenant_id\", \"name\", \"code\", \"kind\", \"value\", \"currency\", \"applies_to\", \"valid_from\", \"valid_until\", \"max_redemptions\", \"per_payer_limit\", \"min_subto`
- **POST /commerce/admin/discounts** [malformed, owner] server error on name: oversize string
  - status 500 `internal`, trace `liu32jbhda1bptlsckesaeouek`, source `services/commerce/api-admin.ts:1301`
  - request: `{"query":{},"body":{"name":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"insert into \"discounts\" (\"id\", \"tenant_id\", \"name\", \"code\", \"kind\", \"value\", \"currency\", \"applies_to\", \"valid_from\", \"valid_until\", \"max_redemptions\", \"per_payer_limit\", \"min_subto`
- **PUT /commerce/memberships/mem_01m43c4cbde399rh10fthk4sr9/freeze** [scenario, guardian] server error 500 on PUT /commerce/memberships/mem_01m43c4cbde399rh10fthk4sr9/freeze
  - status 500 `internal`, trace `gguppfnalhq2270pdgj146kqvk`, source `?`
  - request: `{"body":{"from":"later","until":"much later","reason":"e2e"}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /webhooks/stripe** [scenario, anonymous] server error 503 on POST /webhooks/stripe
  - status 503, trace `kt48nc1ahe1714o0lif9o0231c`, source `?`
  - request: `{}`
  - response: `{"status":503,"error":"webhook not configured"}`
- **POST /webhooks/stripe/connect** [scenario, anonymous] server error 503 on POST /webhooks/stripe/connect
  - status 503, trace `ucg1tg9umq37t8fdrani14et5o`, source `?`
  - request: `{}`
  - response: `{"status":503,"error":"webhook not configured"}`

### Wrong status (35)

- **POST /commerce/admin/cases** [scenario, finance] unknown category: expected 4xx with an error code
  - status 200, trace `vdi6f9je3h1ajl4ddj8qpsrcm0`, source `?`
  - request: `{}`
  - response: `{"sla":{"breached":false,"dueAt":"2026-10-13T15:01:39.397Z","hoursLeft":71,"state":"on_track"},"athleteName":null,"status":"open","openedAt":"2026-10-10T15:01:39.397Z","nextStatuses":["in_progress","awaiting_family","resolved"],"category":"weather","payer":{"email":"sara@elite.academy","name":"Sara `
- **POST /commerce/admin/cases** [scenario, finance] blank subject: expected 4xx with an error code
  - status 200, trace `0389lc4d4pmm3t14o6r6a8q38o`, source `?`
  - request: `{}`
  - response: `{"sla":{"breached":false,"dueAt":"2026-10-11T15:01:39.547Z","hoursLeft":23,"state":"on_track"},"athleteName":null,"status":"open","openedAt":"2026-10-10T15:01:39.547Z","nextStatuses":["in_progress","awaiting_family","resolved"],"category":"billing","payer":{"email":"sara@elite.academy","name":"Sara `
- **PATCH /commerce/admin/cases/cas_01m4k5ay6vedrbqbzr8wxwq3wv** [scenario, finance] unknown priority: expected 4xx with an error code
  - status 200, trace `lc1mvlcq84tpbomg4e987dshlo`, source `?`
  - request: `{}`
  - response: `{"payer":{"email":"sara@elite.academy","name":"Sara Al Mansoori","userId":"usr_01m43c4aajeakvvp9jgz6jbbkz"},"assigneeName":"Farah Al Nuaimi","athleteId":null,"athleteName":null,"description":"Charged twice for the same kit.","status":"in_progress","resolvedAt":null,"number":"CASE-00026","slaDueAt":"`
- **POST /commerce/admin/connect/onboarding** [scenario, owner] unknown country: expected 4xx with an error code
  - status 200, trace `m66ho9c1rf7qief5sk8ecivves`, source `?`
  - request: `{}`
  - response: `{"status":{"accountRef":"acct_…5e42","chargesEnabled":false,"connected":true,"country":"AE","currentlyDue":[],"detailsSubmitted":true,"payoutsEnabled":false,"state":"restricted","updatedAt":"2026-10-04T13:11:40.252Z"},"url":"https://connect.stripe.test/setup/acct_demo_6d36289b1d1093845e42","expiresA`
- **POST /commerce/admin/discounts** [scenario, finance] create discount: expected 2xx
  - status 400 `invalid_argument`, trace `tatau5ln31uu1sp5spnc8a9nj8`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Pick at least one item type","details":null,"internal_message":null}`
- **POST /commerce/admin/discounts** [scenario, finance] discount: expected 2xx
  - status 400 `invalid_argument`, trace `1bqebb2m5hnf5va9li6ven1d8c`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Pick at least one item type","details":null,"internal_message":null}`
- **POST /commerce/admin/discounts** [scenario, finance] A creates: expected 2xx
  - status 400 `invalid_argument`, trace `vgme0qopmekuvp7ih14rkfqjls`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Pick at least one item type","details":null,"internal_message":null}`
- **POST /commerce/admin/invoices/void** [scenario, owner] bulk upper bound: expected 4xx with an error code
  - status 200, trace `ork003s8kqo346dilh73fvdi40`, source `?`
  - request: `{}`
  - response: `{"failed":[{"id":"inv_00000000000000000000000000","message":"Invoice not found"}],"ok":[]}`
- **POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment** [scenario, coach] coach POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment: expected 403
  - status 404 `not_found`, trace `783hqi4g8u7ou4p4t26j93fbv8`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment** [scenario, guardian] guardian POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment: expected 403
  - status 404 `not_found`, trace `d9qgfnaf87bsj67v25dnai72pk`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment** [scenario, athlete] athlete POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment: expected 403
  - status 404 `not_found`, trace `utfgjnsupkfof900k0hff6i1dg`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment** [scenario, medical] medical POST /commerce/admin/orders/ord_00000000000000000000000000/desk-payment: expected 403
  - status 404 `not_found`, trace `m31rjbua3jj5a5qo9monood2ng`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/orders/ord_01m4k5a7p4ec6bxekdbd6rbzx4/desk-payment** [scenario, coach] coach desk payment: expected 403
  - status 404 `not_found`, trace `6e0qtrqrruiodb5k8cosg0eoao`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/orders/quote** [scenario, owner] quote: zero quantity: expected 4xx with an error code
  - status 200, trace `vv0j3c375gupedi1rk7cmos8d0`, source `?`
  - request: `{}`
  - response: `{"tax":{"amountMinor":0,"currency":"AED"},"issuer":null,"discount":{"amountMinor":0,"currency":"AED"},"subtotal":{"amountMinor":12000,"currency":"AED"},"promo":null,"problems":[{"field":"lines.0.quantity","message":"Quantity must be at least 1"}],"currency":"AED","total":{"amountMinor":12000,"curren`
- **POST /commerce/admin/orders/quote** [scenario, owner] quote: negative quantity: expected 4xx with an error code
  - status 200, trace `6rgh4ci90l16aeqegpvvpmvqa0`, source `?`
  - request: `{}`
  - response: `{"tax":{"amountMinor":0,"currency":"AED"},"issuer":null,"discount":{"amountMinor":0,"currency":"AED"},"subtotal":{"amountMinor":12000,"currency":"AED"},"promo":null,"problems":[{"field":"lines.0.quantity","message":"Quantity must be at least 1"}],"currency":"AED","total":{"amountMinor":12000,"curren`
- **POST /commerce/admin/orders/quote** [scenario, owner] quote: fractional quantity: expected 4xx with an error code
  - status 200, trace `8bv4cfbj9ssuldmscjpus7b0l8`, source `?`
  - request: `{}`
  - response: `{"tax":{"amountMinor":0,"currency":"AED"},"issuer":null,"discount":{"amountMinor":0,"currency":"AED"},"subtotal":{"amountMinor":12000,"currency":"AED"},"promo":null,"problems":[{"field":"lines.0.quantity","message":"Quantity must be at least 1"}],"currency":"AED","total":{"amountMinor":12000,"curren`
- **POST /commerce/admin/orders/quote** [scenario, owner] quote: unknown product: expected 4xx with an error code
  - status 200, trace `8pk0187h6nbegjncjfhe75s30s`, source `?`
  - request: `{}`
  - response: `{"tax":{"amountMinor":0,"currency":"AED"},"issuer":null,"discount":{"amountMinor":0,"currency":"AED"},"subtotal":{"amountMinor":0,"currency":"AED"},"promo":null,"problems":[{"field":"lines.0.productId","message":"Unknown product"},{"field":"lines.0","message":"A custom item needs a description and a`
- **POST /commerce/admin/orders/quote** [scenario, owner] quote: unknown variant: expected 4xx with an error code
  - status 200, trace `9up0ipjvj5ugt4227t3j72lbfk`, source `?`
  - request: `{}`
  - response: `{"tax":{"amountMinor":0,"currency":"AED"},"issuer":null,"discount":{"amountMinor":0,"currency":"AED"},"subtotal":{"amountMinor":12000,"currency":"AED"},"promo":null,"problems":[],"currency":"AED","total":{"amountMinor":12000,"currency":"AED"},"lines":[{"athleteId":null,"athleteName":null,"descriptio`
- **POST /commerce/admin/orders/quote** [scenario, owner] quote: no lines: expected 4xx with an error code
  - status 200, trace `sfk5649psqpsd610kpgpmqs660`, source `?`
  - request: `{}`
  - response: `{"tax":{"amountMinor":0,"currency":"AED"},"issuer":null,"discount":{"amountMinor":0,"currency":"AED"},"subtotal":{"amountMinor":0,"currency":"AED"},"promo":null,"problems":[{"field":"lines","message":"Add at least one item"}],"currency":"AED","total":{"amountMinor":0,"currency":"AED"},"lines":[]}`
- **POST /commerce/admin/payment-plans** [scenario, finance] first due date in the past: expected 4xx with an error code
  - status 200, trace `lefhcjjj15gld1vk6lq4n3ep1k`, source `?`
  - request: `{}`
  - response: `{"payer":{"email":"sara@elite.academy","name":"Sara Al Mansoori","userId":"usr_01m43c4aajeakvvp9jgz6jbbkz"},"nextDue":{"amount":{"amountMinor":1667,"currency":"AED"},"dueOn":"2026-10-07"},"description":"Instalments · INV-00123","orderId":null,"createdAt":"2026-10-10T15:01:35.045Z","instalments":[{"a`
- **POST /commerce/admin/plans** [scenario, owner] blank name: expected 4xx with an error code
  - status 200, trace `suo8aku8q2qssqc3und45dofk4`, source `?`
  - request: `{}`
  - response: `{"price":{"amountMinor":15000,"currency":"AED"},"id":"pln_01m4k5b3hwe6wvnv8znjtfyev2","name":"","cadence":"monthly","teamId":null,"description":"e2e plan","active":true}`
- **POST /commerce/admin/refunds** [scenario, coach] coach issues a staff refund: expected 403
  - status 404 `not_found`, trace `i4kqte413f5qb6kfdgjvudsrug`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/refunds** [scenario, athlete] athlete issues a staff refund: expected 403
  - status 404 `not_found`, trace `1sbhesicknbnac825rvns7tth0`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/refunds** [scenario, coach] coach POST /commerce/admin/refunds: expected 403
  - status 404 `not_found`, trace `3fnufhkph41ea69vdtei0dr3mg`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/refunds** [scenario, guardian] guardian POST /commerce/admin/refunds: expected 403
  - status 404 `not_found`, trace `lnmc2ikia7p2kl3am31s9oabkc`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/refunds** [scenario, athlete] athlete POST /commerce/admin/refunds: expected 403
  - status 404 `not_found`, trace `g697a36ie2fjnbdqsvstjvm9po`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/refunds** [scenario, medical] medical POST /commerce/admin/refunds: expected 403
  - status 404 `not_found`, trace `kc6so9ed6aj7q9ef7647buumc4`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"order not found","details":null,"internal_message":null}`
- **POST /commerce/admin/refunds/decide** [scenario, owner] reject: expected rfd_01m4k5aeb9ee6tqnr50aqtxybh in ok[] This refund has already been decided
  - status 200, trace `uvdppdndhg52k9335dg2637i6c`, source `?`
  - request: `{}`
  - response: `{"failed":[{"id":"rfd_01m4k5aeb9ee6tqnr50aqtxybh","message":"This refund has already been decided"}],"ok":[]}`
- **GET /commerce/admin/returns** [scenario, finance] finance reads /commerce/admin/returns
  - status 403 `permission_denied`, trace `6mj8pcivqrc784bqvt4uase2qc`, source `?`
  - request: `{}`
  - response: `{"code":"permission_denied","message":"missing permission returns.manage","details":null,"internal_message":null}`
- **POST /commerce/admin/wallets/adjust** [scenario, finance] a debit cannot take the wallet below zero
  - status 400 `invalid_argument`, trace `534hfpd8d6vvrb219esvtn652o`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"A debit can't take the wallet below zero","details":null,"internal_message":null}`
- **POST /commerce/admin/wallets/adjust** [scenario, finance] expiry not a date: expected 4xx with an error code
  - status 200, trace `vdk4kt72jbmjs056b8hnb2bkc8`, source `?`
  - request: `{}`
  - response: `{"payer":{"email":"sara@elite.academy","name":"Sara Al Mansoori","userId":"usr_01m43c4aajeakvvp9jgz6jbbkz"},"at":"2026-10-10T15:01:32.320Z","source":"promo","id":"ltx_01m4k5arh5e7hvp0a18c054zzb","amount":{"amountMinor":100,"currency":"AED"},"actorName":"Karim Saleh","expiresOn":"2026-10-11","kind":"`
- **POST /commerce/admin/wallets/adjust** [scenario, finance] lower-case currency: expected 4xx with an error code
  - status 200, trace `ae3fthfhthfkqgrbeklks7ccek`, source `?`
  - request: `{}`
  - response: `{"payer":{"email":"sara@elite.academy","name":"Sara Al Mansoori","userId":"usr_01m43c4aajeakvvp9jgz6jbbkz"},"at":"2026-10-10T15:01:32.378Z","source":"promo","id":"ltx_01m4k5arjweq89c35fc3znb6v6","amount":{"amountMinor":100,"currency":"aed"},"actorName":"Karim Saleh","expiresOn":null,"kind":"credit_g`
- **GET /commerce/plans** [scenario, guardian] a retired plan is hidden from families
  - status 200, trace `2gpg9u5ejan5oh08s145rnv2es`, source `?`
  - request: `{}`
  - response: `{"plans":[{"active":true,"cadence":"monthly","description":"e2e plan","id":"pln_01m4k47d6me5pracn0tec71h1d","name":"","price":{"amountMinor":15000,"currency":"AED"},"teamId":null},{"active":true,"cadence":"monthly","description":"e2e plan","id":"pln_01m4k56876ee59hvdva0z7jrqc","name":"","price":{"am`
- **POST /commerce/returns** [scenario, guardian] unknown reason: expected 4xx with an error code
  - status 200, trace `6pg2ta04t2kh1i8pvcief9bfh4`, source `?`
  - request: `{}`
  - response: `{"payer":{"email":"sara@elite.academy","name":"Sara Al Mansoori","userId":"usr_01m43c4aajeakvvp9jgz6jbbkz"},"resolution":"refund","reason":"bogus","history":[{"at":"2026-10-10T15:01:27.124Z","byUserId":"usr_01m43c4aajeakvvp9jgz6jbbkz","note":null,"status":"requested"}],"id":"rtn_01m4k5akeve7ks5tvfyf`
- **POST /commerce/returns** [scenario, guardian] second return: expected 2xx
  - status 412 `failed_precondition`, trace `d2lsoo08kru8n1d1g1d9qnijvk`, source `?`
  - request: `{}`
  - response: `{"code":"failed_precondition","message":"That's more than you bought","details":null,"internal_message":null}`

## competition

### Wrong status (1)

- **POST /competition/fixtures/fxt_01m4k5a0qced4vqmzsckdtdbw4/result** [scenario, owner] swims on a non-gala: expected a 4xx invalid_argument
  - status 200, trace `6n7m0dek1kbm7dh57llhkbp9s0`, source `?`
  - request: `{}`
  - response: `{"fixture":{"away":{"entryId":"cen_01m4k5a0qced4a6jwbz7rb0x1n","name":"e2e-Rivals-e658bb8d","ours":false},"awayEntryId":"cen_01m4k5a0qced4a6jwbz7rb0x1n","canEnterResult":true,"competitionId":"cmp_01m4k5a0qced39yrgps1zv8myx","competitionName":"e2e-league-0271528a","decider":null,"endsAt":"2026-10-08T`

## config

### Wrong status (1)

- **GET /config/bootstrap** [scenario, anon] pre-release version string: expected 200, got 400 invalid_argument
  - status 400 `invalid_argument`, trace `sotdri0fanrphojo0h4rvhtsb4`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"version must be a version number","details":null}`

## development

### Wrong status (5)

- **PUT /development/athletes/ath_01m43c4dv8epkrv8kzrcyh4t4z/card-photo** [scenario, coach] photo must be a stored file reference: expected a 4xx with an error code
  - status 200, trace `990775sjj1i47cttpnvbr5s6f0`, source `?`
  - request: `{}`
  - response: `{"portrait":{"kind":"photo","uri":"https://evil.example/x.png"},"athleteId":"ath_01m43c4dv8epkrv8kzrcyh4t4z","hideNumbersUnderAge":null,"can":{"awardSpecial":true,"setPhoto":true},"photoConsent":true,"specials":[{"athleteId":"ath_01m43c4dv8epkrv8kzrcyh4t4z","awardedBy":"usr_01m43c4aj9e98af632zvj6tdr`
- **POST /development/award-templates** [scenario, owner] unknown kind: expected a 4xx with an error code
  - status 200, trace `ishj74t6tbcrtpn55sproa5v30`, source `?`
  - request: `{}`
  - response: `{"sportKey":null,"issuedCount":0,"active":true,"kind":"mystery","updatedAt":"2026-10-10T15:01:18.928Z","certificate":{"accent":"gold","body":"{name} earned {award} in {period}.","title":"Well done"},"name":"e2e-bad-06f3c36d","oncePerPeriod":false,"id":"awt_01m4k5abegec6ax8sr9x4a17qs","description":"`
- **POST /development/goals** [scenario, owner] create as owner should succeed
  - status 412 `failed_precondition`, trace `0eglcn5ar7v4706mj2pm6p5cc4`, source `?`
  - request: `{}`
  - response: `{"code":"failed_precondition","message":"This athlete already has 1 active goal (the limit is 1). Finish or drop one first.","details":null,"internal_message":null}`
- **POST /development/scouting/notes** [scenario, coach] a plain coach writing a panel-only note: expected a 4xx with an error code
  - status 200, trace `00788sodsbfm9987c10b8ne21k`, source `?`
  - request: `{}`
  - response: `{"id":"sct_01m4k5ad6demd9a23d9pw4t7bh","rating":4,"visibility":"panel","isMine":true,"tags":["pace"],"body":"sentinel-scout-1a12655324d-never-printed e2e","authorName":"Daniel Costa","context":"e2e","createdAt":"2026-10-10T15:01:20.717Z","subject":{"detail":"e2e FC · b. 2016 · Football","name":"e2e-`
- **GET /development/teams/tea_01m43c4bc8etp9fabfrexr27tf/battery** [scenario, frontDesk] frontDesk cannot read a team battery: expected 403/404
  - status 200, trace `i0605qqu3bbku71k96mnphrvpk`, source `?`
  - request: `{}`
  - response: `{"tests":[{"cardAttribute":{"football":"pac"},"decimals":2,"description":"Standing start, timing gates at 0 and 20 m. Best of two.","format":"number","key":"sprint_20m","label":"20m sprint","lowerIsBetter":true,"max":7,"min":2.6,"short":"20m","unit":"s"},{"cardAttribute":{"football":"dri"},"decimals`

## facilities

### Server errors (5xx) (5)

- **POST /facilities/bookings/preview** [malformed, owner] server error on resourceId: oversize string
  - status 500 `internal`, trace `v67nrcmmc70hg5o1vq52s46dsc`, source `services/facilities/api.ts:989`
  - request: `{"query":{},"body":{"resourceId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /facilities/bookings/preview** [malformed, owner] server error on kind: oversize string
  - status 500 `internal`, trace `cr60lq02kcg1ci9uuusou1m11g`, source `services/facilities/api.ts:989`
  - request: `{"query":{},"body":{"resourceId":"res_01m43gn1j9eht90sp90031353w","kind":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /facilities/bookings/preview** [malformed, owner] server error on title: oversize string
  - status 500 `internal`, trace `6gu2vphtc9f1o9nv56iqtiekv4`, source `services/facilities/api.ts:989`
  - request: `{"query":{},"body":{"resourceId":"res_01m43gn1j9eht90sp90031353w","kind":"e2e","title":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /facilities/bookings/preview** [malformed, owner] server error on start: oversize string
  - status 500 `internal`, trace `lpg6t31rm7p84air7ljbi7mkb4`, source `services/facilities/api.ts:989`
  - request: `{"query":{},"body":{"resourceId":"res_01m43gn1j9eht90sp90031353w","kind":"e2e","title":"e2e","start":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /facilities/bookings/preview** [valid, owner] server error on a schema-valid request
  - status 500 `internal`, trace `1titvn99mv1i8bk4kn9o5anj2o`, source `services/facilities/api.ts:989`
  - request: `{"query":{},"body":{"resourceId":"res_01m43gn1j9eht90sp90031353w","kind":"e2e","title":"e2e","start":"e2e","end":"e2e","headcount":1,"customer":{"kind":"e2e"}},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`

## files

### Wrong status (1)

- **POST /files/uploads** [scenario, guardian] fractional size: got 200
  - status 200, trace `906e5rnq04fs49mdn7ap7rs99g`, source `?`
  - request: `{"body":{"purpose":"message","name":"e2e-scan-7566e635.pdf","mime":"application/pdf","sizeBytes":10.5,"sha256":"84043c4794d2e298b64dc8cec1e5c2071be2c82d210c0dd51011c8d8bc5a5b4b"}}`
  - response: `{"expiresAt":"2026-10-10T15:16:32.885Z","file":{"id":"fil_01m4k5as24emj8kscq6ft9n1a8","mime":"application/pdf","name":"e2e-scan-7566e635.pdf","purpose":"message","sha256":"84043c4794d2e298b64dc8cec1e5c2071be2c82d210c0dd51011c8d8bc5a5b4b","sizeBytes":10.5,"status":"pending","storage":"object","upload`

## finance

### Server errors (5xx) (1)

- **POST /finance/pay-profiles** [scenario, finance] server error 500 on POST /finance/pay-profiles
  - status 500 `internal`, trace `ovhbfvo11l70noqk13bhb2lur0`, source `?`
  - request: `{"body":{"staffId":"stf_71b4sxzj0y8bb97679s06wb3m3","branchScopeId":"scp_01m43c4bc7e2ta738m9p0q7v7z","startsOn":"January","endsOn":null,"salaryMonthlyMinor":300000,"allowances":[{"label":"Transport","monthlyMinor":20000}],"perSessionMinor":5000,"perMatchMinor":0,"assistantRateBps":5000,"commissionBp`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"update \"pay_profiles\" set \"display_name\" = 'e2e-staff-29aa9468', \"starts_on\" = 'January', \"salary_monthly_minor\" = '300000', \"bank\" = '{\"bankName\":\"E2E Bank\",\"accountName\":\"E2E Person\",\"ib`

### Wrong status (6)

- **POST /finance/categories** [scenario, finance] duplicate category code is a client error
  - status 200 `ee_tjgoewkk`, trace `u3fu8anu9qkknb372uthk2qa9c`, source `?`
  - request: `{}`
  - response: `{"id":"exc_01m4k5b00ae8cs975bdc43w547","archived":false,"name":"e2e-dup-dc3773ec","vatReclaimable":true,"code":"ee_tjgoewkk"}`
- **POST /finance/expenses** [scenario, finance] an expense to an archived vendor is refused
  - status 200, trace `088apvsdjl30nghk8c8l3cef9s`, source `?`
  - request: `{}`
  - response: `{"incurredOn":"2026-10-09","payee":{"kind":"vendor","name":"e2e-vendor-13cb6317","vendorId":"ven_01m4k5b0aqezwtvpfqecrqa1ha"},"vat":{"amountMinor":238,"currency":"AED"},"submittedAt":"2026-10-10T15:01:40.625Z","branch":{"id":"scp_01m43c4bc7e2ta738m9p0q7v7z","name":"Downtown Sports Park"},"decidedByN`
- **PATCH /finance/settings** [scenario, finance] negative approval threshold: expected 4xx with an error code
  - status 200, trace `e4ffbcmpumad2dafed7mpe61v8`, source `?`
  - request: `{}`
  - response: `{"receiptRequiredOverMinor":1000,"wpsEmployerId":"1000123456789","wpsEmployerRoutingCode":"302620122","approvalThresholdMinor":-1}`
- **PATCH /finance/settings** [scenario, finance] fractional approval threshold: expected 4xx with an error code
  - status 200, trace `a1mi41ftrkghmqgokkf4vne38c`, source `?`
  - request: `{}`
  - response: `{"receiptRequiredOverMinor":1000,"wpsEmployerId":"1000123456789","wpsEmployerRoutingCode":"302620122","approvalThresholdMinor":10.5}`
- **PATCH /finance/settings** [scenario, finance] negative receipt limit: expected 4xx with an error code
  - status 200, trace `3ceg5ip7v86mo6ad4lf5r7qlvs`, source `?`
  - request: `{}`
  - response: `{"receiptRequiredOverMinor":-1,"wpsEmployerId":"1000123456789","wpsEmployerRoutingCode":"302620122","approvalThresholdMinor":10.5}`
- **POST /finance/vendors** [scenario, finance] edit an unknown vendor
  - status 400 `invalid_argument`, trace `5e93n1hfukddd0hp5m043fcftg`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"A TRN / VAT number is 15 digits","details":null,"internal_message":null}`

## frontdesk

### Wrong status (1)

- **POST /front-desk/visitors** [scenario, owner] owner signs in a visitor: expected 2xx
  - status 400 `invalid_argument`, trace `mlms55tlnpm2tdmn957qfbfvqo`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Just the name — no phone or ID numbers","details":null,"internal_message":null}`

## iam

### Server errors (5xx) (1)

- **PATCH /iam/grants/grt_01m4k5b0b0ea3b18d84hm0rd4p** [scenario, owner] bad expiry: expected 400, got 500 internal
  - status 500 `internal`, trace `fs897lrj03e69g1sdrc152cs3s`, source `?`
  - request: `{}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`

## identity

### Tenant isolation (1)

- **POST /identity/switch-tenant** [scenario, guardian] guardian switching to Ace: expected 404, got 200
  - status 200, trace `kmu3bevrkmu9sl1gnbnnrmk6ek`, source `?`
  - request: `{}`
  - response: `{"flags":{"aiPreview":false,"multiBranch":false,"onlinePayments":false},"account":{"id":"acc_01m43c4k8aehrvb880tergep5m","name":"Elite Group"},"memberships":[{"personas":["family"],"tenant":{"brandColor":"#0E7C66","id":"ten_01m43c4bbpejn92pxrs90tk3nj","logoUrl":null,"name":"Elite Sports Academy","sl`

## marketing

### Wrong status (3)

- **POST /marketing/audiences/preview** [scenario, owner] more than 10 named people: got 200
  - status 200, trace `eea9sgln70g7ak5cf8l4ve2fqo`, source `?`
  - request: `{}`
  - response: `{"byPersona":{"adult_athlete":0,"guardian":0},"excludedNoConsent":{},"bucket":"1","recipients":0,"description":"One household","approvalRequired":false,"reachable":{},"excludedBlocked":0}`
- **POST /marketing/campaigns** [scenario, owner] duplicate channels: got 200
  - status 200, trace `3ock4ilu1mvmdeab3tpkbs77bs`, source `?`
  - request: `{"body":{"name":"e2e-campaign-815ce559","kind":"bulk","audience":{"scopeIds":[],"teamIds":[],"sportKeys":[],"personas":["guardian"],"languages":[],"consentChannels":["in_app"]},"channels":["in_app","in_app"],"content":{"default":{"en":{"title":"Hello {{first_name}}","body":"Join us at {{academy_name`
  - response: `{"approvedAt":null,"recipients":0,"sendAt":null,"approvalRequired":false,"templateId":null,"schedule":null,"sentAt":null,"results":{"byChannel":{},"clicked":0,"conversions":0,"delivered":0,"failed":0,"opened":0,"recipients":0,"sent":0,"skipped":0,"unsubscribed":0},"version":1,"kind":"bulk","createdB`
- **POST /marketing/templates** [scenario, owner] unavailable language: got 200
  - status 200, trace `n9pvihhslrg80hjqcangok8o5c`, source `?`
  - request: `{"body":{"name":"e2e-tpl-e93d9a46","channels":["in_app"],"content":{"default":{"en":{"title":"t","body":"ok"},"fr":{"title":"t","body":"ok"}}}}}`
  - response: `{"id":"mtp_01m4k5bae8eqdvky2pqaenf431","channels":["in_app"],"name":"e2e-tpl-e93d9a46","updatedAt":"2026-10-10T15:01:50.660Z","updatedByName":"Reem Aziz","content":{"default":{"en":{"body":"ok","title":"t"}}}}`

## notifications

### Server errors (5xx) (3)

- **GET /notifications** [scenario, guardian] malformed cursor: got 500 internal an internal error occurred
  - status 500 `internal`, trace `06chiagfs86mvi42evoqo9l2g8`, source `?`
  - request: `{}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **POST /notifications/admin/announcements** [scenario, owner] sendAt not a date: got 500 internal an internal error occurred
  - status 500 `internal`, trace `ga89ari2ijfvn7aj9tg2f1g3ls`, source `?`
  - request: `{"body":{"audience":{"scopeIds":[],"teamIds":[],"personas":["guardian"]},"channels":["in_app"],"title":"e2e-notice-14dfc59e","body":"Training is moved to the main pitch this week.","sendAt":"next tuesday"}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`
- **GET /notifications/admin/deliveries** [scenario, owner] malformed cursor: got 500 internal an internal error occurred
  - status 500 `internal`, trace `fo4efe9i97a2lpqc706ffgeki4`, source `?`
  - request: `{}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Invalid time value"}`

### Wrong status (1)

- **PATCH /notifications/preferences** [scenario, guardian] unknown delivery mode: got 200
  - status 200, trace `j40b9hfc92lqdq3v5sk7krtjl4`, source `?`
  - request: `{}`
  - response: `{"pushDevices":0,"children":[{"athleteId":"ath_01m43c4c42ehzv20yat79kvadb","name":"Adam Al Mansoori"},{"athleteId":"ath_01m43c4c65edt889kzy3c6v3ce","name":"Layla Al Mansoori"}],"preference":{"children":{},"digestAt":"19:30","matrix":{"account":{"email":true,"in_app":true,"push":true,"sms":false,"wha`

### Schema gaps (1)

- **GET /notifications/admin/providers/sms** [scenario, owner] missing or mistyped: provider:string, sender:string
  - status 200, trace `otm4jc7kbehn8rtl3l8adep698`, source `?`
  - request: `{}`
  - response: `{"channel":"sms","status":"unconfigured","credentialFields":[{"fields":[{"label":"AppSid","name":"appSid","secret":true},{"label":"Delivery report secret","name":"webhookSecret","secret":true}],"provider":"unifonic"},{"fields":[{"label":"Account SID","name":"accountSid","secret":false},{"label":"Aut`

## people

### Wrong status (5)

- **GET /people/athletes/:id** [scenario, guardian] guardian reads own child: expected 2xx, got 403 permission_denied
  - status 403 `permission_denied`, trace `c3npvvtu82c281hegnrt8kvfmo`, source `?`
  - request: `{}`
  - response: `{"code":"permission_denied","message":"missing permission athletes.view","details":null,"internal_message":null}`
- **PUT /people/athletes/:id/guardians** [scenario, owner] new guardian without an email: expected 400, got 200 
  - status 200, trace `guj93f3jcpbumletqoruao90c8`, source `?`
  - request: `{}`
  - response: `{"isPayer":false,"athleteId":"ath_01m4k5d93ae7nac3fyttj083tf","relationship":"father","consents":{"medical":false,"photo":false,"transport":false},"custodyNote":null,"canPickUp":true,"userId":"usr_01m4k4a9b0ej2aw5bjvvnhr5p6","communication":{"channels":["push","email"],"language":"en"},"user":{"emai`
- **DELETE /people/athletes/:id/guardians/:id** [scenario, owner] the last guardian of a minor stays: expected 412, got 200 
  - status 200, trace `klvda5bmqolsi25vljv5s1rckg`, source `?`
  - request: `{}`
  - response: `{"removed":true}`
- **PUT /people/offers/:id/extend** [scenario, owner] extend an unknown offer: expected 404, got 400 invalid_argument
  - status 400 `invalid_argument`, trace `iqei7s42jiph0ke6guen9c24vg`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Expected a offer id (ofr_…)","details":null,"internal_message":null}`
- **POST /people/trials/slots** [scenario, branchManager] schedule a session as branchManager: expected 2xx, got 404 not_found
  - status 404 `not_found`, trace `v6moa7l1itt2jiq32r46560lh4`, source `?`
  - request: `{}`
  - response: `{"code":"not_found","message":"team not found","details":null,"internal_message":null}`

## realtime

### Wrong status (1)

- **GET /live/changes** [scenario, owner] only the committed write produced a notice
  - status 101, source `?`
  - request: `{}`
  - response: `[{"t":"hello"},{"op":"update","at":"2026-10-10T15:03:02.309Z","t":"change","id":"ath_01m43c4dv8epkrv8kzrcyh4t4z","resource":"athlete"},{"op":"update","at":"2026-10-10T15:03:02.353Z","t":"change","id":"ath_01m43c4dv8epkrv8kzrcyh4t4z","resource":"athlete"}]`

## reports

### Server errors (5xx) (2)

- **POST /reports/run** [scenario, owner] run coach_utilisation should succeed
  - status 500 `internal`, trace `8el7l4cnqk8rtbrofnk8coo8oc`, source `?`
  - request: `{"body":{"key":"coach_utilisation","filters":{"period":"12w"}}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"InvalidArg, Failed to convert js number to serde_json::Number"}`
- **POST /reports/saved** [scenario, tenantB] B saves its own report with client-sent tenant hints should succeed
  - status 500 `internal`, trace `0k7hlb6gjv0t4g261h9rea6ue4`, source `?`
  - request: `{}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"insert into \"rpt_people\" (\"user_id\", \"tenant_id\", \"name\", \"email\", \"updated_at\") values ('01a106c2-2ae3-7077-913c-d2353216d69e', '01a106c2-4d0b-754c-962e-efca4de149f3', 'Reem Aziz', '', '2026-10-`

## safety

### Wrong status (1)

- **POST /safety/pickup-people** [scenario, guardian] add pickup person: got 412 failed_precondition Up to 10 people can be on a pickup list
  - status 412 `failed_precondition`, trace `qkr169u306jus04rajpfsea2p0`, source `?`
  - request: `{}`
  - response: `{"code":"failed_precondition","message":"Up to 10 people can be on a pickup list","details":null,"internal_message":null}`

## scheduling

### Wrong status (1)

- **GET /schedule/resources** [scenario, owner] the new resource is listed on its branch
  - status 200, trace `p1of51kjmlattredsaug9vqdk0`, source `?`
  - request: `{}`
  - response: `{"items":[{"branchScopeId":"scp_01m43c4bc7e2ta738m9p0q7v7z","capacity":22,"id":"res_01m43gn1j9eht90sp90031353w","kind":"pitch","location":null,"name":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`

## settings

### Schema gaps (1)

- **GET /settings/effective** [valid, owner] response differs from its declared type: $.etagHeader: required field missing
  - status 200, trace `d7nldbm27h8l02abikartr7tfk`, source `services/settings/api.ts:37`
  - request: `{"query":{},"headers":{}}`
  - response: `{"scope":"tenant","entries":[{"clamped":false,"editable":true,"enforced":false,"inherited":"latn","key":"appearance.digits","locked":null,"overridden":false,"planBlocked":false,"planGate":null,"redacted":false,"rowVersion":0,"secret":null,"source":"default","sourceRef":null,"value":"latn"},{"clamped`

## structure

### Server errors (5xx) (17)

- **POST /admin/age-rules** [malformed, owner] server error on seasonId: oversize string
  - status 500 `internal`, trace `9qf92vulugctk1d1bimt55g5p0`, source `services/structure/api.ts:438`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","seasonId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
- **POST /admin/rollover/preview** [malformed, owner] server error on fromSeasonId: oversize string
  - status 500 `internal`, trace `vmvhq59jlrfqedj8jc2dnkddc0`, source `services/structure/rollover.ts:14`
  - request: `{"query":{},"body":{"fromSeasonId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
- **POST /admin/rollover/preview** [malformed, owner] server error on toSeasonId: oversize string
  - status 500 `internal`, trace `ccau8ji10ns3225nerf2mnbb0k`, source `services/structure/rollover.ts:14`
  - request: `{"query":{},"body":{"fromSeasonId":"00000000-0000-7000-8000-000000000001","toSeasonId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/rollover/preview** [valid, owner] server error on a schema-valid request
  - status 500 `internal`, trace `bqe4erejko3dpjm5tg893o7b78`, source `services/structure/rollover.ts:14`
  - request: `{"query":{},"body":{"fromSeasonId":"00000000-0000-7000-8000-000000000001","toSeasonId":"00000000-0000-7000-8000-000000000001"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/seasons** [malformed, owner] server error on idempotencyKey: oversize string
  - status 500 `internal`, trace `soiipcu07ts8j3qkqa4in95eb4`, source `services/structure/api.ts:134`
  - request: `{"query":{},"body":{"idempotencyKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a scope id (scp_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/seasons** [malformed, owner] server error on organizationScopeId: oversize string
  - status 500 `internal`, trace `8lbl8ba0t2i2fiu0qfa653iq64`, source `services/structure/api.ts:134`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","organizationScopeId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a scope id (scp_…), got \"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
- **POST /admin/seasons** [malformed, owner] server error on name: oversize string
  - status 500 `internal`, trace `egph8plagsejces9mdhk03s8i8`, source `services/structure/api.ts:134`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","organizationScopeId":"00000000-0000-7000-8000-000000000001","name":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a scope id (scp_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/seasons** [malformed, owner] server error on startsOn: oversize string
  - status 500 `internal`, trace `ll7djfupj962euv23mh4546bbo`, source `services/structure/api.ts:134`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","organizationScopeId":"00000000-0000-7000-8000-000000000001","name":"e2e","startsOn":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a scope id (scp_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/seasons** [valid, owner] server error on a schema-valid request
  - status 500 `internal`, trace `fojrhfrqovbbatk55ofqor3lmc`, source `services/structure/api.ts:134`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","organizationScopeId":"00000000-0000-7000-8000-000000000001","name":"e2e","startsOn":"2026-01-15","endsOn":"2026-01-15","ageCutoff":"e2e"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a scope id (scp_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/seasons/:id/status** [malformed, owner] server error on id: bad id not-an-id
  - status 500 `internal`, trace `ctbom9cmtab88o95scjhp6n1ts`, source `services/structure/api.ts:222`
  - request: `{"query":{},"body":{"status":"e2e"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"not-an-id\""}`
- **POST /admin/seasons/:id/status** [malformed, owner] server error on id: bad id ../../etc/pa
  - status 500 `internal`, trace `608ekms9e02e2judvenl25kpqo`, source `services/structure/api.ts:222`
  - request: `{"query":{},"body":{"status":"e2e"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"../../etc/passwd\""}`
- **POST /admin/seasons/:id/status** [malformed, owner] server error on id: bad id %00
  - status 500 `internal`, trace `bvthn3cahf4fvppu3aa5vfpm9s`, source `services/structure/api.ts:222`
  - request: `{"query":{},"body":{"status":"e2e"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"%00\""}`
- **POST /admin/seasons/:id/status** [malformed, owner] server error on id: bad id 000000000000
  - status 500 `internal`, trace `os3ijqc2tp1o2099j1q2vp1rqo`, source `services/structure/api.ts:222`
  - request: `{"query":{},"body":{"status":"e2e"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000`
- **POST /admin/seasons/:id/status** [malformed, owner] server error on status: oversize string
  - status 500 `internal`, trace `qidkh8lfvsjj56egaahl4gon9o`, source `services/structure/api.ts:222`
  - request: `{"query":{},"body":{"status":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/seasons/:id/status** [valid, owner] server error on a schema-valid request
  - status 500 `internal`, trace `lnfp35theee53187rhoutiu9cg`, source `services/structure/api.ts:222`
  - request: `{"query":{},"body":{"status":"e2e"},"headers":{}}`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"00000000-0000-7000-8000-000000000001\""}`
- **POST /admin/windows** [malformed, owner] server error on seasonId: oversize string
  - status 500 `internal`, trace `qerrdt142kthrauj71ok3k8erk`, source `services/structure/api.ts:297`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","seasonId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a season id (sea_…), got \"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
- **POST /admin/windows** [malformed, owner] server error on teamId: oversize string
  - status 500 `internal`, trace `tn3dekpde26s5mvcne4idfvkbg`, source `services/structure/api.ts:297`
  - request: `{"query":{},"body":{"idempotencyKey":"e2e","seasonId":"sea_01m43c4bsae0b8jyt2m88vhrrf","teamId":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
  - response: `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"Expected a team id (tea_…), got \"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`

## support

### Wrong status (1)

- **PUT /support/sessions/sps_0e831f3ps4ctfpveahg1g6xz7d/exit** [scenario, owner] exit an unknown session: expected 404
  - status 400 `invalid_argument`, trace `pr3lc04ub440uouhgq792tiv60`, source `?`
  - request: `{}`
  - response: `{"code":"invalid_argument","message":"Expected a impersonationSession id (ims_…)","details":null,"internal_message":null}`

## tenancy

### Wrong status (1)

- **GET /tenancy/structure** [scenario, frontDesk] front desk GET /tenancy/structure: expected 2xx, got 403 permission_denied
  - status 403 `permission_denied`, trace `9etpg7urp8cc4jejhnblco0hnk`, source `?`
  - request: `{}`
  - response: `{"code":"permission_denied","message":"missing permission structure.view","details":null,"internal_message":null}`

## Triage of findings not fixed in this lane (api-validation, PR 36)

Fixed here: the 5xx-to-4xx input validation and permission-before-existence items. The rest of the
"wrong status" list is not fixed here. Each group below is either a probe-expectation error (the
server answer is right; the probe's expectation or fixture is wrong) or a product behaviour that
needs an owner or a service lane. Nothing here was fixed by loosening a check. These groupings come
from reading the finding text, not from re-running each probe; re-run the e2e probe after the owning
lane lands to confirm.

| Finding | Class | Owner / next step |
| --- | --- | --- |
| attendance: `POST /schedule/sessions` 412 "needs at least one coach" | Probe expectation: the rule is deliberate; the probe creates a session with athletes and no coach | probe fixture adds a coach |
| audit: `POST /audit/reveal` unknown event should be 404 | Real bug | audit lane: answer `not_found` for a missing event id before the grant check result is shown |
| commerce: connect/onboarding unknown country; 3 discount creates expected 2xx; refund decide "already decided"; finance `GET admin/returns`; wallet debit below zero; retired plan visible to families; second return expected 2xx | Mixed: wallet debit below zero, "already decided" and the second return are deliberate rules (probe expectation error). Unknown country, retired-plan visibility and finance read of returns are real | commerce lane follow-up |
| competition: swims on a non-gala | Probe expectation: a swim belongs to a gala, rejecting is correct | probe fixture |
| config/bootstrap: pre-release version returns 400 | Probe expectation: only released `x.y.z` versions are accepted | probe fixture |
| development: card-photo file ref, goals created as owner, panel-only scouting note, frontDesk team battery | Real: permission and file-ref rules need a decision on who may do what | development lane |
| finance: duplicate category code, expense to an archived vendor, edit unknown vendor | Duplicate code and archived vendor are deliberate (probe expectation); unknown vendor should be `not_found` | finance lane |
| frontdesk: visitor sign-in | Real | frontdesk lane |
| marketing: audience preview with more than 10 named people; template in an unavailable language | Real: preview must cap names; language fallback is a product decision | marketing lane / owner decision |
| people: guardian 403 on own child; last guardian of a minor removable; guardian added with no email (5 findings) | Real product bugs (safeguarding): a minor must keep one guardian, a guardian reads their own child | people lane, priority |
| realtime: notices | Real | realtime lane |
| safety: pickup list limit | Real: list limit should clamp, not fail | safety lane |
| scheduling: resource list | Real | scheduling lane |
| support: exit an unknown session returns 400 | Probe expectation: the probe sends a malformed id, so 400 is right | probe fixture uses a well-formed unknown id |
| tenancy: frontDesk 403 on `/tenancy/structure` | Real: front desk needs `structure.view` or the console must not call it | owner decision on the role |

## Found on the 2026-10-11 re-run

| Service | Finding | Status |
| --- | --- | --- |
| iam | `POST /iam/grants` accepted a `subjectUserId` that is not an active member of the caller's academy (probe "a grant for someone who is not a member of the academy is refused", expects 400/404). The grant was inert, since the active tenant comes from identity memberships | Fixed: `createGrant` calls `identity.memberCheck` before writing and answers `404 not_found` "user not found" (no existence leak); test in `services/iam/grants.test.ts` |

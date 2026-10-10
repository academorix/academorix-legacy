# Brief: fix-loop-phase3-backend-fixes-1

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `service-builder`                                  |
| Spec / task | fix for wave "backend-fixes" of `docs/briefs/051/loop-phase3.json`     |
| Date        | 2026-10-08          |

## Goal

The verify commands below exit 0 again, by fixing only what the wave's briefs changed.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- /Users/akouta/Projects/academorix/docs/briefs/050.1-fix-backend-tests.md

## Files you may touch

- `services/config/api.test.ts`
- `services/config/compose.test.ts`
- `services/lib/rate-limit.test.ts`
- `services/tenancy/tree.ts`
- `services/studio/drills.ts`
- `services/identity/account-deletion.test.ts`

## Files you must not touch

- Everything not listed above. Never weaken a check, delete a test, add `// @ts-ignore`, `any` casts or eslint/oxlint disables to make it pass.

## Steps

1. Read each failure below; find the cause in the files you may touch.
2. Fix the cause the way the original briefs intended. If the fix needs a file outside your list, stop and say so in the report.

### Failures

`pnpm verify`

```text
@academorix/backend:test: {"code":"ok","duration":2.36775,"endpoint":"planLimits","level":"info","message":"request completed","service":"tenancy","span_id":"6mdjk56ndl1o4","time":"2026-10-08T05:38:33.164Z","trace_id":"u4kr7bp32r3lb2gbtsrvrvhlr0","uid":"usr_01m4d0af29eddabaky6g3w6da1"}
@academorix/backend:test: {"endpoint":"addMembership","level":"info","message":"starting request","service":"identity","span_id":"ecspnbsgnk92u","time":"2026-10-08T05:38:33.176Z","trace_id":"u4kr7bp32r3lb2gbtsrvrvhlr0","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":9.916708,"endpoint":"addMembership","level":"info","message":"request completed","service":"identity","span_id":"ecspnbsgnk92u","time":"2026-10-08T05:38:33.186Z","trace_id":"u4kr7bp32r3lb2gbtsrvrvhlr0","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":52.798166,"endpoint":"createAthlete","level":"info","message":"request completed","service":"people","span_id":"b3mv2oo8cd4p8","time":"2026-10-08T05:38:33.205Z","trace_id":"u4kr7bp32r3lb2gbtsrvrvhlr0","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createAthlete","level":"info","message":"starting request","service":"people","span_id":"p7fvff8bkaklc","time":"2026-10-08T05:38:33.206Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createUser","level":"info","message":"starting request","service":"identity","span_id":"ihbkfob04cbcm","time":"2026-10-08T05:38:33.209Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":4.636333,"endpoint":"createUser","level":"info","message":"request completed","service":"identity","span_id":"ihbkfob04cbcm","time":"2026-10-08T05:38:33.213Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"planLimits","level":"info","message":"starting request","service":"tenancy","span_id":"o8kbgh695vfni","time":"2026-10-08T05:38:33.216Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0af40e02r8ama8cdyjh0w"}
@academorix/backend:test: {"code":"ok","duration":1.177666,"endpoint":"planLimits","level":"info","message":"request completed","service":"tenancy","span_id":"o8kbgh695vfni","time":"2026-10-08T05:38:33.217Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0af40e02r8ama8cdyjh0w"}
@academorix/backend:test: {"endpoint":"addMembership","level":"info","message":"starting request","service":"identity","span_id":"lp87avjejeetu","time":"2026-10-08T05:38:33.233Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":2.528708,"endpoint":"addMembership","level":"info","message":"request completed","service":"identity","span_id":"lp87avjejeetu","time":"2026-10-08T05:38:33.236Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":43.932459,"endpoint":"createAthlete","level":"info","message":"request completed","service":"people","span_id":"p7fvff8bkaklc","time":"2026-10-08T05:38:33.250Z","trace_id":"50v23t1bresrnriulfsqgtda0g","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createAthlete","level":"info","message":"starting request","service":"people","span_id":"o419b88iabt42","time":"2026-10-08T05:38:33.251Z","trace_id":"1fjufr08rcq806n4p13f1juvu4","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"createAthlete","error":"missing permission athletes.create","level":"error","message":"request failed","service":"people","span_id":"o419b88iabt42","time":"2026-10-08T05:38:33.253Z","trace_id":"1fjufr08rcq806n4p13f1juvu4","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"code":"permission_denied","duration":2.646667,"endpoint":"createAthlete","level":"info","message":"request completed","service":"people","span_id":"o419b88iabt42","time":"2026-10-08T05:38:33.253Z","trace_id":"1fjufr08rcq806n4p13f1juvu4","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"endpoint":"getAthlete","level":"info","message":"starting request","service":"people","span_id":"h6s9fgeuidduu","time":"2026-10-08T05:38:33.254Z","trace_id":"jgcgsjag0jg1atfpfun61uihs4","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"code":"ok","duration":12.721792,"endpoint":"getAthlete","level":"info","message":"request completed","service":"people","span_id":"h6s9fgeuidduu","time":"2026-10-08T05:38:33.267Z","trace_id":"jgcgsjag0jg1atfpfun61uihs4","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"endpoint":"enrollAthlete","level":"info","message":"starting request","service":"people","span_id":"8p2l4ravvuohi","time":"2026-10-08T05:38:33.282Z","trace_id":"mgl6jlog0v0lp7omopscbkn1hk","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"enrollAthlete","error":"your role can't enroll athletes on this team","level":"error","message":"request failed","service":"people","span_id":"8p2l4ravvuohi","time":"2026-10-08T05:38:33.289Z","trace_id":"mgl6jlog0v0lp7omopscbkn1hk","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"code":"permission_denied","duration":7.282208,"endpoint":"enrollAthlete","level":"info","message":"request completed","service":"people","span_id":"8p2l4ravvuohi","time":"2026-10-08T05:38:33.289Z","trace_id":"mgl6jlog0v0lp7omopscbkn1hk","uid":"usr_01m4d0a72pekfbg9ke8px5nsyq"}
@academorix/backend:test: {"endpoint":"createAthlete","level":"info","message":"starting request","service":"people","span_id":"pv6sa0k4jejmk","time":"2026-10-08T05:38:33.290Z","trace_id":"moevrtamucacttklmuiradnh4g","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"createAthlete","error":"missing permission athletes.create","level":"error","message":"request failed","service":"people","span_id":"pv6sa0k4jejmk","time":"2026-10-08T05:38:33.292Z","trace_id":"moevrtamucacttklmuiradnh4g","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"code":"permission_denied","duration":2.14075,"endpoint":"createAthlete","level":"info","message":"request completed","service":"people","span_id":"pv6sa0k4jejmk","time":"2026-10-08T05:38:33.292Z","trace_id":"moevrtamucacttklmuiradnh4g","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"endpoint":"getAthlete","level":"info","message":"starting request","service":"people","span_id":"80obmpa5ij71o","time":"2026-10-08T05:38:33.292Z","trace_id":"3vq79280qm9unaehhangpds7ps","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"getAthlete","error":"missing permission athletes.view","level":"error","message":"request failed","service":"people","span_id":"80obmpa5ij71o","time":"2026-10-08T05:38:33.293Z","trace_id":"3vq79280qm9unaehhangpds7ps","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"code":"permission_denied","duration":0.387709,"endpoint":"getAthlete","level":"info","message":"request completed","service":"people","span_id":"80obmpa5ij71o","time":"2026-10-08T05:38:33.293Z","trace_id":"3vq79280qm9unaehhangpds7ps","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"endpoint":"enrollAthlete","level":"info","message":"starting request","service":"people","span_id":"stvcan4irgpba","time":"2026-10-08T05:38:33.293Z","trace_id":"cjild6i9i8p7og3q35t4qt4f7c","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"enrollAthlete","error":"your role can't enroll athletes on this team","level":"error","message":"request failed","service":"people","span_id":"stvcan4irgpba","time":"2026-10-08T05:38:33.300Z","trace_id":"cjild6i9i8p7og3q35t4qt4f7c","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"code":"permission_denied","duration":6.838917,"endpoint":"enrollAthlete","level":"info","message":"request completed","service":"people","span_id":"stvcan4irgpba","time":"2026-10-08T05:38:33.300Z","trace_id":"cjild6i9i8p7og3q35t4qt4f7c","uid":"usr_01m4d0af3te3hre0jf7fzryhbg"}
@academorix/backend:test: {"endpoint":"createAthlete","level":"info","message":"starting request","service":"people","span_id":"80b6rg3tguq16","time":"2026-10-08T05:38:33.301Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createUser","level":"info","message":"starting request","service":"identity","span_id":"fiv2feu4a4an0","time":"2026-10-08T05:38:33.303Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":6.599667,"endpoint":"createUser","level":"info","message":"request completed","service":"identity","span_id":"fiv2feu4a4an0","time":"2026-10-08T05:38:33.309Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"planLimits","level":"info","message":"starting request","service":"tenancy","span_id":"1uc1ei0a8sev4","time":"2026-10-08T05:38:33.313Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0af71e65bcv2201qggwt9"}
@academorix/backend:test: {"code":"ok","duration":2.245541,"endpoint":"planLimits","level":"info","message":"request completed","service":"tenancy","span_id":"1uc1ei0a8sev4","time":"2026-10-08T05:38:33.316Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0af71e65bcv2201qggwt9"}
@academorix/backend:test: {"endpoint":"addMembership","level":"info","message":"starting request","service":"identity","span_id":"8tn5s2jja9o32","time":"2026-10-08T05:38:33.329Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":3.156541,"endpoint":"addMembership","level":"info","message":"request completed","service":"identity","span_id":"8tn5s2jja9o32","time":"2026-10-08T05:38:33.332Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":47.872625,"endpoint":"createAthlete","level":"info","message":"request completed","service":"people","span_id":"80b6rg3tguq16","time":"2026-10-08T05:38:33.349Z","trace_id":"khs2u2e6f2gukdv9l3e90hjhac","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"setAthleteStatus","level":"info","message":"starting request","service":"people","span_id":"mpt2ooeaubeso","time":"2026-10-08T05:38:33.349Z","trace_id":"fn2k9rhmttue2a26p8lckd97uk","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"setAthleteStatus","error":"your role can't change an athlete's status","level":"error","message":"request failed","service":"people","span_id":"mpt2ooeaubeso","time":"2026-10-08T05:38:33.356Z","trace_id":"fn2k9rhmttue2a26p8lckd97uk","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"permission_denied","duration":6.354375,"endpoint":"setAthleteStatus","level":"info","message":"request completed","service":"people","span_id":"mpt2ooeaubeso","time":"2026-10-08T05:38:33.356Z","trace_id":"fn2k9rhmttue2a26p8lckd97uk","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"requestTransfer","level":"info","message":"starting request","service":"people","span_id":"5hnbtucjju0vi","time":"2026-10-08T05:38:33.356Z","trace_id":"4iktlr5u647mbvq7nogr6h6ohg","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":26.868625,"endpoint":"requestTransfer","level":"info","message":"request completed","service":"people","span_id":"5hnbtucjju0vi","time":"2026-10-08T05:38:33.383Z","trace_id":"4iktlr5u647mbvq7nogr6h6ohg","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"decideTransfer","level":"info","message":"starting request","service":"people","span_id":"3hem3sdflrjra","time":"2026-10-08T05:38:33.384Z","trace_id":"j3fhpfhb6vksa53q6ce3ennnek","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"permission_denied","endpoint":"decideTransfer","error":"your role can't approve transfers","level":"error","message":"request failed","service":"people","span_id":"3hem3sdflrjra","time":"2026-10-08T05:38:33.391Z","trace_id":"j3fhpfhb6vksa53q6ce3ennnek","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"permission_denied","duration":7.027291,"endpoint":"decideTransfer","level":"info","message":"request completed","service":"people","span_id":"3hem3sdflrjra","time":"2026-10-08T05:38:33.391Z","trace_id":"j3fhpfhb6vksa53q6ce3ennnek","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"verifyDocument","level":"info","message":"starting request","service":"people","span_id":"bvcou6brvemoa","time":"2026-10-08T05:38:33.399Z","trace_id":"qp6esf9lh1v4lntfg80aj0inc4","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":8.929,"endpoint":"verifyDocument","level":"info","message":"request completed","service":"people","span_id":"bvcou6brvemoa","time":"2026-10-08T05:38:33.408Z","trace_id":"qp6esf9lh1v4lntfg80aj0inc4","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createAthlete","level":"info","message":"starting request","service":"people","span_id":"c20n538k0b2n6","time":"2026-10-08T05:38:33.409Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createUser","level":"info","message":"starting request","service":"identity","span_id":"8q9hs8u9635oa","time":"2026-10-08T05:38:33.414Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":5.66975,"endpoint":"createUser","level":"info","message":"request completed","service":"identity","span_id":"8q9hs8u9635oa","time":"2026-10-08T05:38:33.420Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"planLimits","level":"info","message":"starting request","service":"tenancy","span_id":"o1m1n9odrfdik","time":"2026-10-08T05:38:33.423Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0afafe1k9che8bf277rhg"}
@academorix/backend:test: {"code":"ok","duration":1.761125,"endpoint":"planLimits","level":"info","message":"request completed","service":"tenancy","span_id":"o1m1n9odrfdik","time":"2026-10-08T05:38:33.425Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0afafe1k9che8bf277rhg"}
@academorix/backend:test: {"endpoint":"addMembership","level":"info","message":"starting request","service":"identity","span_id":"69l8arsmf86ag","time":"2026-10-08T05:38:33.441Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":2.918125,"endpoint":"addMembership","level":"info","message":"request completed","service":"identity","span_id":"69l8arsmf86ag","time":"2026-10-08T05:38:33.444Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":49.330709,"endpoint":"createAthlete","level":"info","message":"request completed","service":"people","span_id":"c20n538k0b2n6","time":"2026-10-08T05:38:33.458Z","trace_id":"i99ntmpiqm2uouqdjvkplbipro","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createAthlete","level":"info","message":"starting request","service":"people","span_id":"n1aha3p4p3a00","time":"2026-10-08T05:38:33.459Z","trace_id":"ul6942m9c33qq5v3d1hnt4gg74","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"createUser","level":"info","message":"starting request","service":"identity","span_id":"b4v933eq0en9i","time":"2026-10-08T05:38:33.463Z","trace_id":"ul6942m9c33qq5v3d1hnt4gg74","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"code":"ok","duration":3.468792,"endpoint":"createUser","level":"info","message":"request completed","service":"identity","span_id":"b4v933eq0en9i","time":"2026-10-08T05:38:33.467Z","trace_id":"ul6942m9c33qq5v3d1hnt4gg74","uid":"usr_01m4d0a8bsesetpk5npb5ek48k"}
@academorix/backend:test: {"endpoint":"planLimits","level":"info","message":"starting request","service":"tenancy","span_id":"1144qmojuatr0","time":"2026-10-08T05:38:33.470Z","trace_id":"ul6942m9c33qq5v3d1hnt4gg74","uid":"usr_01m4d0afbxemfv9p45fqsw9w59"}
@academorix/backend:test: {"code":"ok","duration":1.791542,"endpoint":"planLimits","level":"info","message":"request completed","service":"tenancy","span_id":"1144qmojuatr0","time":"2026-10-08T05:38:33.472Z","trace_id":"ul6942m9c33qq5v3d1hnt4gg74","uid":"usr_01m4d0afbxemfv9p45fqsw9w59"}
```

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `pnpm verify`

## Report

What failed and why, what you changed (file:line), the tail of each verify command.

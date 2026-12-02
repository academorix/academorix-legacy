# Lukas pending (rebuilt 2 Dec after the Figentra AWS suspension; the old box 1 state was lost)

## Box
- New box 1: KS account i-0d834e97b0cf40b6f, academorix-box1 100.106.78.98, 8 cores (to be resized to 32).
  Hub restored from bundle 20261202T1414Z; development fast-forwarded to f6672d3da5; rescue lane/b2-* refs fetched.
- sweep-pause stays until Idris says go. The fast gate waits for the pnpm install (HeroUI Pro token via Infisical machine identity; owner).
- Box 2 is gone. Lost: 3101 s6 0a698b6190, 2589 m1, 2887 m2 merges, in-flight 3070 rest, 3112, 3113.

## Next, in order (after the install)
1. Gate scripts re-uploaded (recovered from the transcript), then gates-fast on f6672d3da5 → FASTGATE GREEN + STARTUP-SMOKE. Report to Idris.
2. Batch 24 rebuild on f6672d3da5: 3070p2, 3100, 2860, 3104, 3078, 3063, 2810, 867 s1 (mediaday 4).
3. Info runs: fw-alone (9 files left), verify-3103 (8564e55c9f: 4 files alone, then the assistant suite).
4. 2c ACA-3034 tips: forward-merge onto f6672d3da5 (f1 baf2473b2b, t1 620697abc0, t5 32f6a5c9f6, t7 d95b4a1e9f, t8 40502550ec).
5. Batch 25 candidates and the held list: see batch-hold.txt and FIG-88.

## Rules in force
- Land gate = format + typecheck + cheap guards; max 8 per train; admin-merge on box-green; awaiting-land label is the queue.
- Release gate: no production (incl. cutover) until staging-aws passes full suite (0 new reds) + STARTUP-SMOKE + click-through. Go/no-go Mon 14 Dec (locked).
- Bug intake: Triage + Bug + found-by-test (+ area), filed only after an ALONE failure on a fresh DB.
- Ratchets only shrink: contribution boundaries (row 39 = 256 accepted for 3035), locale 14393.
- Ceilings (known-on-main): oversight initial 630.1, oversight total 2074.8, console total 4782.8.

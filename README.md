# box-tooling snapshot (20261202T1918Z)

Copy of the build-box tooling so GitHub holds it (CTO 2 Dec; replaces ACA-3149 cross-account images). Never merged into development.

- opt-box/: /opt/box as installed on box 1 (bootstrap, runner, train, bin).
- etc-academorix-build-box/box.conf: variable names only; every value replaced with <set-on-box>. instance.env is not copied.
- state/: Lukas's ledgers (pending, holds, known-on-main ceilings, gate-script dated copies, logs). /work/state/deploy is not copied.
- gate-scripts/: /work/tmp/lukas/*.sh, /work/tmp/*.sh and *.py (the land gate and test-box runners).

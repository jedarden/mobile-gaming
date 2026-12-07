# file-size fixture

The violating `assets/big.bin` (30.5 MiB, at the 30 MiB hard per-file limit)
is generated at test time into a temp copy of this directory by
`tests/portal/check-bundle.test.js`. The test asserts the checker exits 1
naming `file-size` with severity error.

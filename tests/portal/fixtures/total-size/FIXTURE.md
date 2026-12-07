# total-size fixture

The violating `assets/big.bin` (a 5.5 MB filler, pushing the bundle over the
5 MB total-size budget) is generated at test time into a temp copy of this
directory by `tests/portal/check-bundle.test.js` — the repo never carries the
bulk bytes. The test asserts the checker exits 1 naming `total-size`.

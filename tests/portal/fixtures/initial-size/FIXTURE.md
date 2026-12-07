# initial-size fixture

The violating `assets/entry.js` — a ~900 KB high-entropy string literal whose
gzip exceeds the 500 KB initial-download budget — is generated at test time
into a temp copy of this directory by `tests/portal/check-bundle.test.js`.
The test asserts the checker exits 1 naming `initial-size`.

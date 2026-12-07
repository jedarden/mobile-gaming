# file-count fixture

51 generated `assets/gen-<i>.txt` files are written at test time into a temp
copy of this directory by `tests/portal/check-bundle.test.js` — with
index.html that exceeds the 50-file budget. The test asserts the checker
exits 1 naming `file-count`.

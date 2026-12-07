export const fixture = "external-url";
// Request-capable literal: fetch() must trigger external-url (plan §14).
fetch('https://example.com/beacon');

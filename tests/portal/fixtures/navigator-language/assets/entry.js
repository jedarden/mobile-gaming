// Locale read — banned in youtube builds (checker navigator-language).
export const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';

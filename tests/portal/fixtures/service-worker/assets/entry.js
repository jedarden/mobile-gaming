// Offline caching setup — banned in portal bundles (checker service-worker).
export const offline = typeof navigator !== 'undefined' && navigator.serviceWorker;

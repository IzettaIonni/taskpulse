/**
 * TaskPulse runtime configuration.
 *
 * apiMode:
 *   'mock' — in-browser backend (js/api/mock.js). Data lives in this browser's localStorage.
 *            Enforces the same rules as docs/API_CONTRACT.md. Use until the real backend exists.
 *   'http' — real REST backend at apiBaseUrl (docs/openapi.yaml).
 *
 * URL overrides (no file edit needed):  index.html?api=http&base=http://localhost:8080/api/v1
 */
window.TASKPULSE_CONFIG = (function () {
  const config = {
    apiMode: 'mock',
    apiBaseUrl: 'http://localhost:8080/api/v1',
    mockLatencyMs: 150,
    features: {
      // Individual Contribution Score — Out of Scope per Project Charter §2.3.
      // Code is kept as an extension point; switch to true only after sponsor approval.
      ics: false
    }
  };

  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('api') === 'http' || params.get('api') === 'mock') config.apiMode = params.get('api');
    if (params.get('base')) config.apiBaseUrl = params.get('base');
    if (params.get('ics') === '1') config.features.ics = true;
  } catch (e) { /* ignore malformed URL */ }

  return config;
})();

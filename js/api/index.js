/**
 * Picks the API implementation from config. The UI only ever talks to `window.api`.
 */
(function () {
  const cfg = window.TASKPULSE_CONFIG;
  window.api = cfg.apiMode === 'http'
    ? new window.HttpApi(cfg.apiBaseUrl)
    : new window.MockApi({ latencyMs: cfg.mockLatencyMs });
})();

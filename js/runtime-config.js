/**
 * Deployment-time overrides. In the repo this is null (the app runs on the in-browser mock).
 * In production the web server answers this URL with, e.g.:
 *   window.TASKPULSE_RUNTIME = { apiMode: 'http', apiBaseUrl: '/api/v1' };
 */
window.TASKPULSE_RUNTIME = null;

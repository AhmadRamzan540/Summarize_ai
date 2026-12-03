/* SummarizeAI frontend config.
 *
 * Set apiBaseUrl to your deployed backend (Render) to enable History:
 *   apiBaseUrl: "https://summarizeai-api.onrender.com"
 *
 * Leave it empty to run the site with no backend at all — summarization
 * works fully on its own and the History section simply stays hidden.
 * If a backend is configured but unreachable, History stays hidden too;
 * summarization is never affected.
 */
window.SUMMARIZEAI_CONFIG = {
  apiBaseUrl: ""
};

// The site's own addresses. Behind App Hosting, request.url is an internal
// address, so code that needs the visitor's host reads the forwarded headers,
// and trusts them only when they name one of these.
export const SITE_HOSTS = new Set([
  "stmarychicago.web.app",
  "stmary-website--stmary-website.us-east4.hosted.app",
  "www.stmaryofchicago.org",
  "stmaryofchicago.org",
]);

import { NextResponse, type NextRequest } from "next/server";

// Addresses from the old site (stmaryofchicago.org) that people may still have
// bookmarked or find in search results, sent to the matching new pages.
//
// This lives here rather than in next.config.ts because those redirects match
// regardless of case, so "/Gallery" would also catch the new "/gallery" page
// and redirect it to itself. These match the old capitalization exactly.

const EXACT: Record<string, string> = {
  "/Home": "/",
  "/Home/Index": "/",
  "/Home/SwitchLanguage": "/",
  "/Account/Login": "/",
  "/Sermon": "/sermons",
  "/Article": "/articles",
  "/Event": "/events",
  "/Calendar": "/events",
  "/Gallery": "/gallery",
  "/Users": "/staff",
  "/Home/Contact": "/contact",
  "/Home/ComingSoon": "/about-us#history",
  "/Home/AboutCopticChurch": "/about-us#coptic-church-history",
  "/Home/AttendingChurchEttiq": "/about-us#church-etiquette",
  "/Home/DressCode": "/about-us#dress-code",
  "/Donate": "/donate",
};

// Old list pages had ?page=N, which the new list pages understand too.
const KEEP_QUERY = new Set(["/sermons", "/articles"]);

function destination(path: string): string | null {
  if (EXACT[path]) return EXACT[path];
  const article = path.match(/^\/Article\/Details\/(\d+)$/);
  if (article) return `/articles/old-article-${article[1]}`;
  if (/^\/Sermon\/Details\/\d+$/.test(path)) return "/sermons";
  if (path.startsWith("/Event/")) return "/events";
  if (path.startsWith("/Gallery/")) return "/gallery";
  if (path.startsWith("/Users/")) return "/staff";
  if (path.startsWith("/Cause/")) return "/donate";
  return null;
}

// The site's own addresses. Behind App Hosting, request.url is an internal
// address, so the visitor's host comes from the forwarded headers, but only if
// it's one of these: the redirects are cached by the CDN, and an unchecked host
// header would let anyone poison that cache with a redirect to their own site.
const SITE_HOSTS = new Set([
  "stmarychicago.web.app",
  "stmary-website--stmary-website.us-east4.hosted.app",
  "www.stmaryofchicago.org",
  "stmaryofchicago.org",
]);
const DEFAULT_ORIGIN = "https://stmarychicago.web.app";

function siteOrigin(request: NextRequest) {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim();
  if (SITE_HOSTS.has(host)) return `https://${host}`;
  if (/^localhost:\d+$/.test(host)) return `http://${host}`;
  return DEFAULT_ORIGIN;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const target = destination(pathname.replace(/\/$/, "") || "/");
  if (!target) return NextResponse.next();
  const location = KEEP_QUERY.has(target) ? target + search : target;
  return NextResponse.redirect(new URL(location, siteOrigin(request)), 308);
}

export const config = {
  matcher: [
    "/Home/:path*",
    "/Account/:path*",
    "/Sermon/:path*",
    "/Article/:path*",
    "/Event/:path*",
    "/Calendar",
    "/Gallery/:path*",
    "/Users/:path*",
    "/Donate",
    "/Cause/:path*",
  ],
};

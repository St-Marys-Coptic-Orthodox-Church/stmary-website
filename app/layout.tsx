import type { Metadata } from "next";
import localFont from "next/font/local";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { getSiteSettings } from "@/lib/settings";
import { getTheme, isPreview } from "@/lib/theme";
import "./globals.css";

// Pages are rebuilt at most once a day on their own. CMS saves trigger an
// immediate refresh through /api/revalidate, so edits don't wait for this.
export const revalidate = 86400;

// Fonts are stored in app/fonts (all SIL Open Font License, from Google Fonts)
// rather than downloaded at build time: fetching them from Google during App
// Hosting builds failed intermittently and broke deploys.
const plex = localFont({ src: "./fonts/plex-sans.woff2", weight: "400 600", variable: "--font-plex" });
const plexArabic = localFont({
  src: [
    { path: "./fonts/plex-sans-arabic-400.woff2", weight: "400" },
    { path: "./fonts/plex-sans-arabic-500.woff2", weight: "500" },
    { path: "./fonts/plex-sans-arabic-600.woff2", weight: "600" },
  ],
  variable: "--font-plex-arabic",
});
const newsreader = localFont({ src: "./fonts/newsreader.woff2", weight: "400 500", variable: "--font-newsreader" });
const naskh = localFont({ src: "./fonts/noto-naskh-arabic.woff2", weight: "400 500", variable: "--font-naskh" });

// Optional fonts editors can pick in the CMS (Theme). Not preloaded, so a
// visitor only downloads the ones the chosen theme actually uses.
const lora = localFont({ src: "./fonts/lora.woff2", weight: "400 500", variable: "--font-lora", preload: false });
const garamond = localFont({ src: "./fonts/eb-garamond.woff2", weight: "400 500", variable: "--font-garamond", preload: false });
const sourceSans = localFont({ src: "./fonts/source-sans-3.woff2", weight: "400 600", variable: "--font-source-sans", preload: false });
const notoSans = localFont({ src: "./fonts/noto-sans.woff2", weight: "400 600", variable: "--font-noto-sans", preload: false });

const fontVariables = [plex, plexArabic, newsreader, naskh, lora, garamond, sourceSans, notoSans]
  .map((f) => f.variable)
  .join(" ");

export async function generateMetadata(): Promise<Metadata> {
  const theme = await getTheme();
  return {
    title: "St. Mary's Coptic Orthodox Church – Palatine, IL",
    description:
      "St. Mary's Coptic Orthodox Church in Palatine, Illinois. Service times, live streams, sermons and articles in English and Arabic.",
    // Set in the CMS under Theme; defaults to the Coptic cross in the accent color.
    icons: { icon: theme.tabIcon },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [settings, theme, preview] = await Promise.all([getSiteSettings(), getTheme(), isPreview()]);

  return (
    <html
      lang="en"
      className={`${fontVariables} h-full antialiased`}
      data-surface={theme.surface}
      data-heading={theme.headingFont}
      data-body={theme.bodyFont}
      data-text-size={theme.textSize}
      style={{ "--accent": theme.accent, "--accent-hover": theme.accentHover } as React.CSSProperties}
    >
      <body className="flex min-h-full flex-col">
        {preview && (
          <div className="bg-ink px-6 py-2 text-center text-sm text-paper">
            Preview: you&apos;re seeing the draft Theme and Site Text. Visitors still see the live site.{" "}
            {/* A plain link (not next/link) so the exit request reaches the server. */}
            <a href="/api/preview/exit" className="font-medium underline underline-offset-4">
              Exit preview
            </a>
          </div>
        )}
        <Navbar settings={settings} />
        <main className="flex-1">{children}</main>
        <Footer settings={settings} />
      </body>
    </html>
  );
}

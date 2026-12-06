import type { Metadata } from "next";
import {
  EB_Garamond,
  IBM_Plex_Sans,
  IBM_Plex_Sans_Arabic,
  Lora,
  Newsreader,
  Noto_Naskh_Arabic,
  Noto_Sans,
  Source_Sans_3,
} from "next/font/google";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { getSiteSettings } from "@/lib/settings";
import { getTheme } from "@/lib/theme";
import "./globals.css";

// Pages are rebuilt at most once a day on their own. CMS saves trigger an
// immediate refresh through /api/revalidate, so edits don't wait for this.
export const revalidate = 86400;

const plex = IBM_Plex_Sans({ variable: "--font-plex", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexArabic = IBM_Plex_Sans_Arabic({ variable: "--font-plex-arabic", subsets: ["arabic"], weight: ["400", "500", "600"] });
const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], weight: ["400", "500"] });
const naskh = Noto_Naskh_Arabic({ variable: "--font-naskh", subsets: ["arabic"], weight: ["400", "500"] });

// Optional fonts editors can pick in the CMS (Theme). Not preloaded, so a
// visitor only downloads the ones the chosen theme actually uses.
const lora = Lora({ variable: "--font-lora", subsets: ["latin"], weight: ["400", "500"], preload: false });
const garamond = EB_Garamond({ variable: "--font-garamond", subsets: ["latin"], weight: ["400", "500"], preload: false });
const sourceSans = Source_Sans_3({ variable: "--font-source-sans", subsets: ["latin"], weight: ["400", "500", "600"], preload: false });
const notoSans = Noto_Sans({ variable: "--font-noto-sans", subsets: ["latin"], weight: ["400", "500", "600"], preload: false });

const fontVariables = [plex, plexArabic, newsreader, naskh, lora, garamond, sourceSans, notoSans]
  .map((f) => f.variable)
  .join(" ");

export const metadata: Metadata = {
  title: "St. Mary's Coptic Orthodox Church – Palatine, IL",
  description:
    "St. Mary's Coptic Orthodox Church in Palatine, Illinois. Service times, live streams, sermons and articles in English and Arabic.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [settings, theme] = await Promise.all([getSiteSettings(), getTheme()]);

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
        <Navbar settings={settings} />
        <main className="flex-1">{children}</main>
        <Footer settings={settings} />
      </body>
    </html>
  );
}

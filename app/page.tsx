import Image from "next/image";
import Link from "next/link";
import CopticCross from "@/components/CopticCross";
import SectionHeader from "@/components/SectionHeader";
import { getArticles, getGalleryAlbums, getServices, getUpcomingEvents, type Service } from "@/lib/content";
import { eventParts, formatDate, textDirection } from "@/lib/format";
import { getSiteSettings, type SiteSettings } from "@/lib/settings";
import { getSiteText, type SiteText } from "@/lib/theme";
import LiveStreamPlayer from "@/components/LiveStreamPlayer";
import { getArchangelVideos, getStMaryVideos, privacyEmbedUrl, type YTVideo } from "@/lib/youtube";

// The homepage also lists recent YouTube sermons, which the CMS doesn't know
// about, so it refreshes hourly.
export const revalidate = 3600;

function Hero({ sunday, address, text }: { sunday?: Service; address?: string | null; text: SiteText }) {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 md:grid-cols-[1fr_minmax(0,420px)] md:py-24">
      <div>
        <p className="text-sm text-ink-2">{text.heroLocation}</p>
        <h1 className="mt-4 font-display text-[2.5rem] leading-[1.08] font-normal tracking-[-0.02em] text-ink md:text-[3.75rem]">
          {text.heroTitle}
        </h1>
        <p className="mt-6 max-w-[34rem] text-lg leading-8 text-ink-2">
          {text.heroIntro || (
            <>
              {sunday ? `${sunday.name} every Sunday at ${sunday.startTime}.` : "Divine Liturgy every Sunday."}{" "}
              {address ? `${address}.` : null}
            </>
          )}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="#schedule"
            className="flex h-12 items-center rounded-lg bg-accent px-5 text-[0.9375rem] font-medium text-white transition-colors hover:bg-accent-hover"
          >
            Service times
          </Link>
          <Link
            href="#live"
            className="flex h-12 items-center rounded-lg border border-hairline bg-card px-5 text-[0.9375rem] font-medium text-ink transition-colors hover:bg-raised"
          >
            Watch live
          </Link>
        </div>
      </div>

      {/* The one rich moment: the icon of St. Mary, framed like a church window. */}
      <figure className="mx-auto w-full max-w-[420px]">
        <div className="overflow-hidden rounded-t-full border border-gold/40 bg-raised p-2 shadow-[0_8px_24px_rgba(31,27,22,0.08)]">
          <Image
            src={text.heroImage || "/images/st-mary-icon.webp"}
            alt={text.heroImage ? "" : "Icon of St. Mary holding the Christ child"}
            width={900}
            height={900}
            priority
            sizes="(max-width: 768px) 100vw, 420px"
            className="aspect-[4/5] w-full rounded-t-full object-cover"
          />
        </div>
      </figure>
    </section>
  );
}

function Schedule({ services }: { services: Service[] }) {
  if (services.length === 0) return null;
  return (
    <section id="schedule" className="scroll-mt-20 border-y border-hairline bg-card">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <SectionHeader title="Weekly services" subtitle="Times can change around feasts and fasts" link={{ href: "/events", label: "Events" }} />
        <dl className="grid gap-x-12 sm:grid-cols-2">
          {services.map((s) => (
            <div key={`${s.day}-${s.startTime}-${s.name}`} className="grid grid-cols-[112px_1fr] gap-4 border-b border-hairline py-4">
              <dt className="text-[0.9375rem] font-medium text-ink">{s.day}</dt>
              <dd>
                <p className="text-[0.9375rem] text-ink">{s.name}</p>
                <p className="text-sm text-ink-2 tabular-nums">
                  {s.startTime}
                  {s.endTime ? ` – ${s.endTime}` : ""}
                </p>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function LiveStreaming({ settings }: { settings: SiteSettings }) {
  const streams = [
    { name: "St. Mary's Church", place: "Palatine, IL", url: settings.stMaryStreamUrl },
    { name: "Archangel Michael's Church", place: "Our sister parish", url: settings.archangelStreamUrl },
  ].filter((s) => s.url);

  return (
    <section id="live" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
      <SectionHeader title="Live streaming" subtitle="Services stream here while they are happening." />
      <div className="grid gap-6 md:grid-cols-2">
        {streams.map((s) => (
          <div key={s.name}>
            <div className="aspect-video overflow-hidden rounded-xl border border-hairline bg-ink">
              <LiveStreamPlayer url={privacyEmbedUrl(s.url!)} title={`${s.name} live stream`} />
            </div>
            <p className="mt-3 text-[0.9375rem] text-ink">{s.name}</p>
            <p className="text-sm text-ink-2">{s.place}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function VideoCard({ video }: { video: YTVideo }) {
  return (
    <a href={video.url} target="_blank" rel="noopener noreferrer" className="group block">
      <div className="relative aspect-video overflow-hidden rounded-lg bg-raised">
        <Image src={video.thumbnail} alt="" fill className="object-cover" sizes="(max-width: 640px) 100vw, 25vw" />
      </div>
      <p className="mt-2 text-xs text-ink-3 tabular-nums">{formatDate(video.published, "short")}</p>
      <h3 className="mt-1 line-clamp-2 text-sm leading-snug text-ink transition-colors group-hover:text-accent" {...textDirection(video.title)}>
        {video.title}
      </h3>
    </a>
  );
}

async function LatestSermons({ settings }: { settings: SiteSettings }) {
  const playlist = settings.archangelPlaylistId ?? "PL6Oyeq05X3Gtl683LtobWnvsN-wUhJqDy";
  const [stMary, archangel] = await Promise.all([
    getStMaryVideos(settings.stMaryChannelId ?? "UCAPe8CTmWjrNq89B13tCLiQ", 4),
    getArchangelVideos(playlist, 4),
  ]);
  const columns = [
    { title: "St. Mary's Church", href: "https://www.youtube.com/@StMaryChicago/videos", label: "YouTube channel", videos: stMary },
    { title: "Archangel Michael's Church", href: `https://www.youtube.com/playlist?list=${playlist}`, label: "YouTube playlist", videos: archangel },
  ].filter((c) => c.videos.length > 0);
  if (columns.length === 0) return null;

  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <SectionHeader title="Recent sermons" link={{ href: "/sermons", label: "Sermon archive" }} />
      <div className="grid gap-12 lg:grid-cols-2">
        {columns.map((c) => (
          <div key={c.title}>
            <div className="mb-4 flex items-baseline justify-between">
              <h3 className="text-[0.9375rem] font-medium text-ink">{c.title}</h3>
              <a href={c.href} target="_blank" rel="noopener noreferrer" className="text-sm text-ink-2 transition-colors hover:text-ink">
                {c.label}
              </a>
            </div>
            <div className="grid gap-6 sm:grid-cols-2">
              {c.videos.map((v) => (
                <VideoCard key={v.id} video={v} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

async function LatestArticles() {
  const articles = (await getArticles()).slice(0, 3);
  if (articles.length === 0) return null;
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <SectionHeader title="Weekly articles" link={{ href: "/articles", label: "All articles" }} />
      <div className="grid gap-8 md:grid-cols-3">
        {articles.map((a) => (
          <Link key={a.id} href={`/articles/${a.id}`} className="group block">
            {a.coverImage && (
              <div className="relative mb-4 aspect-[3/2] overflow-hidden rounded-xl bg-raised">
                <Image src={a.coverImage} alt="" fill className="object-cover" sizes="(max-width: 768px) 100vw, 33vw" />
              </div>
            )}
            <p className="text-xs text-ink-3">
              {formatDate(a.date)}
              {a.author ? ` · ${a.author}` : ""}
            </p>
            <h3 className="mt-2 font-display text-xl leading-snug text-ink transition-colors group-hover:text-accent" {...textDirection(a.title)}>
              {a.title}
            </h3>
            {a.excerpt && (
              <p className="mt-2 line-clamp-3 text-sm leading-6 text-ink-2" {...textDirection(a.excerpt)}>
                {a.excerpt}
              </p>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}

async function UpcomingEvents() {
  const events = await getUpcomingEvents(4);
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <SectionHeader title="Upcoming events" link={{ href: "/events", label: "All events" }} />
      {events.length === 0 ? (
        <p className="text-[0.9375rem] text-ink-2">No upcoming events are listed right now.</p>
      ) : (
        <ul className="grid gap-x-12 sm:grid-cols-2">
          {events.map((e) => {
            const when = eventParts(e.startDate);
            return (
              <li key={e.id} className="flex gap-4 border-b border-hairline py-4">
                <div className="flex w-14 shrink-0 flex-col items-center rounded-lg border border-hairline bg-card py-2 text-ink">
                  <CopticCross className="size-3 text-accent" />
                  <span className="mt-1 text-xs text-ink-2">{when.month}</span>
                  <span className="text-lg leading-none font-medium tabular-nums">{when.day}</span>
                </div>
                <div>
                  <p className="text-[0.9375rem] text-ink" {...textDirection(e.title)}>{e.title}</p>
                  <p className="text-sm text-ink-2">
                    {e.isRecurring && e.recurringPattern ? e.recurringPattern : `${when.weekday}, ${when.time}`}
                    {e.location ? ` · ${e.location}` : ""}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

async function GalleryPreview() {
  const albums = (await getGalleryAlbums()).filter((a) => a.coverImage).slice(0, 4);
  if (albums.length === 0) return null;
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <SectionHeader title="Gallery" link={{ href: "/gallery", label: "All albums" }} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {albums.map((a) => (
          <Link key={a.id} href="/gallery" className="group block">
            <div className="relative aspect-square overflow-hidden rounded-xl bg-raised">
              <Image src={a.coverImage!} alt="" fill className="object-cover" sizes="(max-width: 768px) 50vw, 25vw" />
            </div>
            <p className="mt-2 text-sm text-ink" {...textDirection(a.title)}>{a.title}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Visit({ text }: { text: SiteText }) {
  const links = [
    { href: "/about-us#church-etiquette", label: "Attending church etiquette" },
    { href: "/about-us#dress-code", label: "Dress code" },
    { href: "/contact", label: "Directions and contact" },
  ];
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <div className="grid gap-8 rounded-2xl border border-hairline bg-card p-8 md:grid-cols-[1fr_auto] md:items-center md:p-12">
        <div>
          <h2 className="font-display text-[1.75rem] leading-tight text-ink">{text.visitTitle}</h2>
          <p className="mt-2 max-w-xl text-[0.9375rem] leading-7 text-ink-2">{text.visitText}</p>
        </div>
        <ul className="space-y-2">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="text-[0.9375rem] font-medium text-accent transition-colors hover:text-accent-hover">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default async function HomePage() {
  const [settings, services, text] = await Promise.all([getSiteSettings(), getServices(), getSiteText()]);
  const sunday = services.find((s) => s.day === "Sunday");

  return (
    <>
      <Hero sunday={sunday} address={settings.address} text={text} />
      <Schedule services={services} />
      <LiveStreaming settings={settings} />
      <LatestSermons settings={settings} />
      <LatestArticles />
      <UpcomingEvents />
      <GalleryPreview />
      <Visit text={text} />
    </>
  );
}

import Image from "next/image";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getGalleryAlbums } from "@/lib/content";
import { formatDate, textDirection } from "@/lib/format";

export const metadata = { title: "Gallery – St. Mary's Coptic Orthodox Church" };

export default async function GalleryPage() {
  const text = await getSiteText();
  const albums = await getGalleryAlbums();

  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <PageHeader title="Gallery" subtitle={text.gallerySubtitle} />

      {albums.length === 0 ? (
        <p className="text-[0.9375rem] text-ink-2">No albums yet.</p>
      ) : (
        <div className="space-y-16">
          {albums.map((album) => {
            const photos = (album.photos ?? []).filter((p) => p.src);
            return (
              <section key={album.id}>
                <div className="mb-4 flex items-baseline justify-between gap-4 border-b border-hairline pb-3">
                  <h2 className="font-display text-[1.5rem] text-ink" {...textDirection(album.title)}>
                    {album.title}
                  </h2>
                  <p className="shrink-0 text-sm text-ink-3 tabular-nums">
                    {album.date ? formatDate(album.date, "month") : null}
                    {photos.length > 0 ? ` · ${photos.length} photos` : ""}
                  </p>
                </div>
                {album.description && (
                  <p className="mb-6 max-w-2xl text-[0.9375rem] leading-7 text-ink-2" {...textDirection(album.description)}>
                    {album.description}
                  </p>
                )}
                {photos.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {photos.map((p, i) => (
                      <figure key={i}>
                        <div className="relative aspect-square overflow-hidden rounded-lg bg-raised">
                          <Image src={p.src!} alt={p.caption ?? ""} fill className="object-cover" sizes="(max-width: 768px) 50vw, 25vw" />
                        </div>
                        {p.caption && <figcaption className="mt-1 text-xs text-ink-2">{p.caption}</figcaption>}
                      </figure>
                    ))}
                  </div>
                ) : album.coverImage ? (
                  <div className="relative aspect-[3/2] max-w-xl overflow-hidden rounded-xl bg-raised">
                    <Image src={album.coverImage} alt="" fill className="object-cover" sizes="576px" />
                  </div>
                ) : (
                  <p className="text-sm text-ink-3">Photos for this album haven&apos;t been added yet.</p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";

/**
 * A live stream that loads YouTube's player only when someone asks for it.
 * Two players on every home-page visit cost phone data and set Google cookies
 * before anyone watches; this shows a button until it's tapped.
 */
export default function LiveStreamPlayer({ url, title }: { url: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    const src = url + (url.includes("?") ? "&" : "?") + "autoplay=1";
    return <iframe src={src} className="h-full w-full" allow="autoplay; fullscreen" allowFullScreen title={title} />;
  }
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className="flex h-full w-full flex-col items-center justify-center gap-3 text-paper transition-colors hover:bg-black/20"
      aria-label={`Watch live: ${title}`}
    >
      <svg viewBox="0 0 24 24" className="size-14" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="currentColor" opacity="0.15" />
        <path d="M10 8.5v7l6-3.5z" fill="currentColor" />
      </svg>
      <span className="text-sm font-medium">Watch live</span>
    </button>
  );
}

/**
 * Whether a "text this number" (sms:) link will open a messaging app here.
 * Phones and tablets handle it; most computers don't (Windows and Chromebooks
 * often do nothing), so on computers we offer "Copy message" instead.
 */
export function canTextFrom(userAgent: string, coarsePointer: boolean): boolean {
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return true;
    // iPadOS reports itself as a Mac; a touch-first screen gives it away.
    if (/Macintosh/i.test(userAgent) && coarsePointer) return true;
    return false;
}

export function canTextHere(): boolean {
    if (typeof navigator === "undefined") return false;
    const coarse = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
    return canTextFrom(navigator.userAgent, coarse);
}

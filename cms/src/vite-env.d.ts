/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** "true" points the CMS at the local Firebase emulators (dev server only). */
    readonly VITE_USE_EMULATORS?: string;
    /** With the emulators, the website to call, e.g. a local `next dev`. Default http://localhost:3000. */
    readonly VITE_SITE_URL?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}

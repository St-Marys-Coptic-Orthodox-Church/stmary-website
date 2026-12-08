// Firebase web app config for the stmary-website project.
// These values are not secrets: access is controlled by Firestore security rules.
/**
 * Where Google sign-in runs. On the CMS's own addresses it runs on that same address
 * (Firebase Hosting serves /__/auth/ on every site), so browsers that keep each site's
 * storage separate (Safari, iPhones, in-app browsers) can finish signing in. Anywhere
 * else (localhost, preview channels) it uses the project's firebaseapp.com address.
 *
 * Each address here needs https://<address>/__/auth/handler listed under "Authorized
 * redirect URIs" on the Web client in Google Cloud Console > APIs & Services > Credentials.
 */
const OWN_AUTH_HOSTS = ["admin-stmarychicago.web.app", "stmary-website.web.app", "admin.stmaryofchicago.org"];

export function authDomainFor(host: string): string {
    return OWN_AUTH_HOSTS.includes(host) ? host : "stmary-website.firebaseapp.com";
}

export const firebaseConfig = {
    apiKey: "AIzaSyD5YjXdKk4x99hW36gP-lfE3may8xkvdyA",
    authDomain: authDomainFor(typeof window === "undefined" ? "" : window.location.host),
    projectId: "stmary-website",
    storageBucket: "stmary-website.firebasestorage.app",
    messagingSenderId: "705443336625",
    appId: "1:705443336625:web:2c1eb33fa86eae792cad90"
};

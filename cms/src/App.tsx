import React, { useCallback, useMemo } from "react";

import {
    AppBar,
    Authenticator,
    CircularProgressCenter,
    Drawer,
    FireCMS,
    FireCMSi18nProvider,
    ModeControllerProvider,
    NavigationRoutes,
    Scaffold,
    SideDialogs,
    SnackbarProvider,
    useBuildLocalConfigurationPersistence,
    useBuildModeController,
    useBuildNavigationController,
    useValidateAuthenticator
} from "@firecms/core";
import {
    FirebaseAuthController,
    FirebaseLoginView,
    FirebaseSignInProvider,
    FirebaseUserWrapper,
    useFirebaseAuthController,
    useFirebaseStorageSource,
    useFirestoreDelegate,
    useInitialiseFirebase,
} from "@firecms/firebase";
import { CenteredView } from "@firecms/ui";
import type { CMSViewsBuilder, EntityCollectionsBuilder } from "@firecms/core";
import { directoryCollections, directoryViews } from "./directory";
import { adminsCollection } from "./collections/admins";
import { siteTextCollection, themeCollection } from "./collections/appearance";
import {
    announcementsCollection,
    articlesCollection,
    eventsCollection,
    galleryCollection,
    pagesCollection,
    sermonsCollection,
    servicesCollection,
    settingsCollection,
    staffCollection
} from "./collections/content";

import { firebaseConfig } from "./firebase_config";
import { useEmulatorsIfAsked } from "./emulators";
import { canEditWebsite, fetchRole } from "./roles";
import { familySearchControllerBuilder } from "./directory/familySearch";

/**
 * Whether firebase_config.ts holds a real project's config, or still the placeholders the
 * template ships. `firecms init` fills them in when you are logged in.
 */
function isFirebaseConfigured(config: Record<string, string>): boolean {
    return Boolean(config.projectId) && Object.values(config).every(value =>
        typeof value === "string"
        && value.length > 0
        && !value.startsWith("YOUR_")
        && !value.includes("["));
}

/**
 * Shown instead of a blank page when firebase_config.ts is still the placeholder the
 * template ships: the app used to throw while rendering, so the browser showed nothing at
 * all and the reason was only in the console.
 */
function MissingFirebaseConfig({ file }: { file: string }) {
    return <div className="flex flex-col items-center justify-center min-h-screen gap-3 p-8 text-center">
        <h1 className="text-2xl font-bold">Firebase config missing</h1>
        <p>Add your Firebase web app config to <code className="font-mono">{file}</code>.</p>
        <p>You can find it in the Firebase console, under Project settings, or run{" "}
            <code className="font-mono">npx @firecms/cli login</code> and scaffold again to have it filled in.</p>
    </div>;
}

function App() {

    if (!isFirebaseConfigured(firebaseConfig)) {
        return <MissingFirebaseConfig file={"src/firebase_config.ts"}/>;
    }

    const {
        firebaseApp,
        firebaseConfigLoading,
        configError
    } = useInitialiseFirebase({
        firebaseConfig
    });
    useEmulatorsIfAsked(firebaseApp);

    // Only people listed in the `admins` collection (doc ID = lowercase email)
    // may open the CMS. Firestore rules enforce the same list for every write.
    const myAuthenticator: Authenticator<FirebaseUserWrapper> = useCallback(async ({ user }) => {
        const email = user?.email?.toLowerCase();
        if (!email || !firebaseApp) return false;
        try {
            if (await fetchRole(firebaseApp, email)) return true;
        } catch (e) {
            console.warn("Admin check failed", e);
        }
        throw Error(`${email} is not allowed to edit this site. Ask an admin to add you.`);
    }, [firebaseApp]);

    // What each person sees depends on their role. Website content and the
    // admin list are for admins only; the rules refuse anyone else anyway.
    const websiteCollections = useMemo(() => [
        announcementsCollection,
        eventsCollection,
        sermonsCollection,
        articlesCollection,
        staffCollection,
        galleryCollection,
        pagesCollection,
        servicesCollection,
        siteTextCollection,
        themeCollection,
        settingsCollection,
        adminsCollection
    ], []);

    const collections: EntityCollectionsBuilder = useCallback(async ({ user }) => {
        if (!firebaseApp) return [];
        const role = await fetchRole(firebaseApp, user?.email).catch(() => null);
        return [...directoryCollections(role), ...(canEditWebsite(role) ? websiteCollections : [])];
    }, [firebaseApp, websiteCollections]);

    // The directory's custom pages (dashboard, visits, Data Health and so on).
    const views: CMSViewsBuilder = useCallback(async ({ user }) => {
        if (!firebaseApp) return [];
        const role = await fetchRole(firebaseApp, user?.email).catch(() => null);
        return directoryViews(role);
    }, [firebaseApp]);

    // Controller used to manage the dark or light color mode
    const modeController = useBuildModeController();

    const signInOptions: FirebaseSignInProvider[] = ["google.com"];

    // Controller for managing authentication
    const authController: FirebaseAuthController = useFirebaseAuthController({
        firebaseApp,
        signInOptions
    });

    // Controller for saving some user preferences locally.
    const userConfigPersistence = useBuildLocalConfigurationPersistence();

    // Delegate used for fetching and saving data in Firestore
    // Text search only for Families, by anyone's name in the family.
    const firestoreDelegate = useFirestoreDelegate({
        firebaseApp,
        textSearchControllerBuilder: familySearchControllerBuilder
    });

    // Controller used for saving and fetching files in storage
    const storageSource = useFirebaseStorageSource({
        firebaseApp
    });

    const {
        authLoading,
        canAccessMainView,
        notAllowedError
    } = useValidateAuthenticator({
        authController,
        authenticator: myAuthenticator,
        dataSourceDelegate: firestoreDelegate,
        storageSource
    });

    const navigationController = useBuildNavigationController({
        disabled: authLoading,
        collections,
        views,
        authController,
        dataSourceDelegate: firestoreDelegate
    });

    if (firebaseConfigLoading || !firebaseApp) {
        return <>
            <CircularProgressCenter/>
        </>;
    }

    if (configError) {
        return <CenteredView>{configError}</CenteredView>;
    }

    return (
        <FireCMSi18nProvider>
            <SnackbarProvider>
                <ModeControllerProvider value={modeController}>
                <FireCMS
                    navigationController={navigationController}
                    authController={authController}
                    userConfigPersistence={userConfigPersistence}
                    dataSourceDelegate={firestoreDelegate}
                    storageSource={storageSource}
                >
                    {({
                          context,
                          loading
                      }) => {

                        if (loading || authLoading) {
                            return <CircularProgressCenter size={"large"}/>;
                        }

                        if (!canAccessMainView) {
                            return <FirebaseLoginView authController={authController}
                                                      firebaseApp={firebaseApp}
                                                      signInOptions={signInOptions}
                                                      notAllowedError={notAllowedError}/>;
                        }

                        return <Scaffold
                            autoOpenDrawer={false}>
                            <AppBar title={"St. Mary Website"}/>
                            <Drawer/>
                            <NavigationRoutes/>
                            <SideDialogs/>
                        </Scaffold>;
                    }}
                </FireCMS>
                </ModeControllerProvider>
            </SnackbarProvider>
        </FireCMSi18nProvider>
    );

}

export default App;

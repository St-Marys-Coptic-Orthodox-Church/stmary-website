import React from "react";
import {
    BookOpen,
    Calendar,
    Clock,
    FileText,
    Globe,
    Heart,
    Image,
    Inbox,
    KeyRound,
    LayoutGrid,
    ListChecks,
    Map,
    Megaphone,
    Mic,
    Palette,
    PencilLine,
    Phone,
    Search,
    Settings,
    Shield,
    ShieldCheck,
    SlidersHorizontal,
    User,
    UserCheck,
    UserSearch,
    Users,
} from "lucide-react";

const ICON_PROPS = { size: 16, strokeWidth: 1.5, "aria-hidden": true as const };

/** Flat solid Coptic cross glyph used for the parish mark. */
export function ParishMark({ size = 18 }: { size?: number }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M12 3v18M3 12h18M9 3h6M9 21h6M3 9v6M21 9v6"/>
        </svg>
    );
}

/** Pick a uniform 16px stroke-1.5 icon for a FireCMS collection or view. */
export function NavIcon({ path, id }: { path: string; id?: string }) {
    const key = (path || id || "").toLowerCase();
    if (key.includes("dashboard")) return <LayoutGrid {...ICON_PROPS}/>;
    if (key.includes("households") || key.includes("families")) return <Users {...ICON_PROPS}/>;
    if (key.includes("people")) return <User {...ICON_PROPS}/>;
    if (key.includes("outsiders")) return <UserSearch {...ICON_PROPS}/>;
    if (key.includes("visits")) return <Heart {...ICON_PROPS}/>;
    if (key.includes("map")) return <Map {...ICON_PROPS}/>;
    if (key.includes("intake")) return <Inbox {...ICON_PROPS}/>;
    if (key.includes("directory/requests")) return <PencilLine {...ICON_PROPS}/>;
    if (key.includes("directory/app-access")) return <KeyRound {...ICON_PROPS}/>;
    if (key.includes("health")) return <ShieldCheck {...ICON_PROPS}/>;
    if (key.includes("sublists")) return <ListChecks {...ICON_PROPS}/>;
    if (key.includes("directory/data")) return <Phone {...ICON_PROPS}/>;
    if (key.includes("directory/quick")) return <Search {...ICON_PROPS}/>;
    if (key.includes("activity")) return <UserCheck {...ICON_PROPS}/>;
    if (key.includes("tasks")) return <ListChecks {...ICON_PROPS}/>;
    if (key.includes("announcements")) return <Megaphone {...ICON_PROPS}/>;
    if (key.includes("events")) return <Calendar {...ICON_PROPS}/>;
    if (key.includes("sermons")) return <Mic {...ICON_PROPS}/>;
    if (key.includes("articles")) return <BookOpen {...ICON_PROPS}/>;
    if (key.includes("gallery")) return <Image {...ICON_PROPS}/>;
    if (key.includes("services")) return <Clock {...ICON_PROPS}/>;
    if (key.includes("staff")) return <Users {...ICON_PROPS}/>;
    if (key.includes("theme")) return <Palette {...ICON_PROPS}/>;
    if (key.includes("sitetext") || key.includes("site_text")) return <SlidersHorizontal {...ICON_PROPS}/>;
    if (key.includes("settings")) return <Settings {...ICON_PROPS}/>;
    if (key.includes("admins")) return <Shield {...ICON_PROPS}/>;
    if (key.includes("pages")) return <FileText {...ICON_PROPS}/>;
    return <Globe {...ICON_PROPS}/>;
}

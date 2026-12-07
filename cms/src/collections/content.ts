import { buildCollection } from "@firecms/core";
import { contentCallbacks } from "../storageCleanup";
import { imageProperty, languageEnum, urlProperty } from "./shared";

// Field names match the old Tina schema so the website maps one-to-one.

export const pagesCollection = buildCollection({
    id: "pages",
    callbacks: contentCallbacks,
    path: "pages",
    name: "Pages",
    singularName: "Page",
    icon: "Article",
    group: "Content",
    properties: {
        title: { name: "Title", dataType: "string", validation: { required: true, max: 200 } },
        description: { name: "SEO Description", dataType: "string", multiline: true, validation: { max: 500 } },
        body: { name: "Body", dataType: "string", markdown: true, validation: { max: 200000 } }
    }
});

export const announcementsCollection = buildCollection({
    id: "announcements",
    callbacks: contentCallbacks,
    path: "announcements",
    name: "Announcements",
    singularName: "Announcement",
    icon: "Campaign",
    group: "Content",
    initialSort: ["date", "desc"],
    properties: {
        title: { name: "Title", dataType: "string", validation: { required: true, max: 200 } },
        date: { name: "Date", dataType: "date", mode: "date", validation: { required: true } },
        language: { name: "Language", dataType: "string", enumValues: languageEnum },
        body: { name: "Body", dataType: "string", markdown: true, validation: { max: 50000 } }
    }
});

export const eventsCollection = buildCollection({
    id: "events",
    callbacks: contentCallbacks,
    path: "events",
    name: "Events",
    singularName: "Event",
    icon: "Event",
    group: "Content",
    initialSort: ["startDate", "desc"],
    properties: {
        title: { name: "Title", dataType: "string", validation: { required: true, max: 200 } },
        startDate: { name: "Start Date & Time", dataType: "date", mode: "date_time", validation: { required: true } },
        endDate: { name: "End Date & Time", dataType: "date", mode: "date_time" },
        location: { name: "Location", dataType: "string", validation: { max: 200 } },
        isRecurring: { name: "Recurring Event", dataType: "boolean" },
        recurringPattern: {
            name: "Recurring Pattern",
            description: "e.g. \"Every Sunday at 8am\"",
            dataType: "string",
            validation: { max: 200 }
        },
        image: imageProperty("Event Image", "events"),
        body: { name: "Description", dataType: "string", multiline: true, validation: { max: 10000 } }
    }
});

export const sermonsCollection = buildCollection({
    id: "sermons",
    callbacks: contentCallbacks,
    path: "sermons",
    name: "Sermons",
    singularName: "Sermon",
    icon: "RecordVoiceOver",
    group: "Content",
    initialSort: ["date", "desc"],
    properties: {
        title: { name: "Title", dataType: "string", validation: { required: true, max: 200 } },
        date: { name: "Date", dataType: "date", mode: "date_time", validation: { required: true } },
        speaker: { name: "Speaker", dataType: "string", validation: { max: 200 } },
        language: { name: "Language", dataType: "string", enumValues: languageEnum },
        audioUrl: urlProperty("Audio URL"),
        videoUrl: urlProperty("Video URL", "YouTube or Vimeo link"),
        thumbnail: imageProperty("Thumbnail", "sermons"),
        body: { name: "Description", dataType: "string", multiline: true, validation: { max: 10000 } }
    }
});

export const articlesCollection = buildCollection({
    id: "articles",
    callbacks: contentCallbacks,
    path: "articles",
    name: "Articles",
    singularName: "Article",
    icon: "MenuBook",
    group: "Content",
    initialSort: ["date", "desc"],
    properties: {
        title: { name: "Title", dataType: "string", validation: { required: true, max: 200 } },
        date: { name: "Published Date", dataType: "date", mode: "date", validation: { required: true } },
        author: { name: "Author", dataType: "string", validation: { max: 200 } },
        language: { name: "Language", dataType: "string", enumValues: languageEnum },
        coverImage: imageProperty("Cover Image", "articles"),
        excerpt: { name: "Excerpt", dataType: "string", multiline: true, validation: { max: 1000 } },
        body: { name: "Body", dataType: "string", markdown: true, validation: { max: 200000 } },
        pdfUrl: urlProperty("PDF link", "Optional: the article as a PDF")
    }
});

export const staffCollection = buildCollection({
    id: "staff",
    callbacks: contentCallbacks,
    path: "staff",
    name: "Staff & Clergy",
    singularName: "Person",
    icon: "Groups",
    group: "Content",
    initialSort: ["order", "asc"],
    properties: {
        name: { name: "Name", dataType: "string", validation: { required: true, max: 200 } },
        title: { name: "Title / Role", dataType: "string", validation: { required: true, max: 200 } },
        type: {
            name: "Type",
            dataType: "string",
            enumValues: { Clergy: "Clergy", Deacon: "Deacon", Staff: "Staff", Community: "Community" }
        },
        photo: imageProperty("Photo", "staff"),
        email: { name: "Email", dataType: "string", email: true, validation: { max: 200 } },
        phone: { name: "Phone", dataType: "string", validation: { max: 50 } },
        body: { name: "Bio", dataType: "string", multiline: true, validation: { max: 10000 } },
        order: { name: "Display Order", dataType: "number", validation: { min: 0, max: 10000 } }
    }
});

export const galleryCollection = buildCollection({
    id: "gallery",
    callbacks: contentCallbacks,
    path: "gallery",
    name: "Gallery Albums",
    singularName: "Album",
    icon: "PhotoLibrary",
    group: "Content",
    initialSort: ["date", "desc"],
    properties: {
        title: { name: "Album Title", dataType: "string", validation: { required: true, max: 200 } },
        date: { name: "Date", dataType: "date", mode: "date" },
        coverImage: imageProperty("Cover Image", "gallery"),
        description: { name: "Description", dataType: "string", multiline: true, validation: { max: 5000 } },
        photos: {
            name: "Photos",
            dataType: "array",
            validation: { max: 500 },
            of: {
                dataType: "map",
                properties: {
                    src: imageProperty("Image", "gallery"),
                    caption: { name: "Caption", dataType: "string", validation: { max: 500 } }
                }
            }
        }
    }
});

export const settingsCollection = buildCollection({
    id: "settings",
    callbacks: contentCallbacks,
    path: "settings",
    name: "Site Settings",
    singularName: "Settings",
    icon: "Settings",
    group: "Site",
    // A single document with the ID "site".
    customId: { site: "Site settings" },
    permissions: { read: true, edit: true, create: true, delete: false },
    properties: {
        address: { name: "Address", dataType: "string", validation: { max: 300 } },
        phone: { name: "Phone", dataType: "string", validation: { max: 50 } },
        email: { name: "Email", dataType: "string", email: true, validation: { max: 200 } },
        zeffyFormUrl: {
            name: "Zeffy Donation Form URL",
            description:
                "From Zeffy: Share > Embed. Paste the form's address: either its page link or the embed address in the code Zeffy gives, like https://www.zeffy.com/embed/donation-form/donate-1027. Shown on the Donate page. Leave blank to use the backup link below instead.",
            dataType: "string",
            url: true,
            validation: {
                max: 2000,
                matches: /^https:\/\/www\.zeffy\.com\/([a-z]{2}-[A-Z]{2}\/)?(embed\/)?(donation-form|ticketing)\/[\w-]+\/?$/,
                matchesMessage: "Must be a Zeffy form address, like https://www.zeffy.com/embed/donation-form/donate-1027"
            }
        },
        donateUrl: {
            name: "Backup Donate URL",
            description: "Only used if the Zeffy form URL above is blank: the Donate page shows a button to this link (e.g. PayPal).",
            dataType: "string",
            validation: { max: 2000 }
        },
        announcementsUrl: urlProperty("This Week's Announcements URL (Google Drive)"),
        announcementsArchiveUrl: urlProperty("Archive of Announcements URL (Google Drive)"),
        virtualMeetingsUrl: urlProperty("Virtual Meetings URL"),
        sundaySchoolUrl: urlProperty("Sunday School Curriculum URL"),
        venueRequestUrl: urlProperty("Venue Request Form URL"),
        prayerRequestUrl: urlProperty("Prayer Request Form URL"),
        commemorationUrl: urlProperty("Commemoration of the Departed Form URL"),
        priestVisitationUrl: urlProperty("Priest Visitation Form URL"),
        askQuestionUrl: urlProperty("Ask a Question Form URL"),
        suggestionUrl: urlProperty("Have a Suggestion Form URL"),
        stMaryStreamUrl: urlProperty("St. Mary's Live Stream URL (YouTube embed)"),
        archangelStreamUrl: urlProperty("Archangel Michael's Live Stream URL (YouTube embed)"),
        stMaryChannelId: { name: "St. Mary's YouTube Channel ID (sermons feed)", dataType: "string", validation: { max: 100 } },
        archangelPlaylistId: { name: "Archangel Michael's YouTube Playlist ID (sermons feed)", dataType: "string", validation: { max: 100 } }
    }
});

const days = {
    Sunday: "Sunday",
    Monday: "Monday",
    Tuesday: "Tuesday",
    Wednesday: "Wednesday",
    Thursday: "Thursday",
    Friday: "Friday",
    Saturday: "Saturday"
};

export const servicesCollection = buildCollection({
    id: "services",
    callbacks: contentCallbacks,
    path: "services",
    name: "Weekly Schedule",
    singularName: "Service",
    description: "The regular weekly services shown on the homepage.",
    icon: "Schedule",
    group: "Site",
    initialSort: ["order", "asc"],
    properties: {
        name: { name: "Service", description: "e.g. Arabic Liturgy", dataType: "string", validation: { required: true, max: 200 } },
        day: { name: "Day", dataType: "string", enumValues: days, validation: { required: true } },
        startTime: { name: "Starts", description: "e.g. 8:30 AM", dataType: "string", validation: { required: true, max: 20 } },
        endTime: { name: "Ends", description: "e.g. 11:30 AM", dataType: "string", validation: { max: 20 } },
        order: { name: "Display Order", dataType: "number", validation: { min: 0, max: 10000 } }
    }
});

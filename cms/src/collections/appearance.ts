import { buildCollection } from "@firecms/core";
import { ColorField } from "../fields/ColorField";
import { publishCallbacks } from "../publish";
import { imageProperty } from "./shared";

// One document each, with the ID "site". Every field is optional: blank means
// the website uses its default (given in each description). Saves go live
// right away, and there is no undo, so note a value before changing it.

export const themeCollection = buildCollection({
    id: "theme",
    path: "theme",
    name: "Theme",
    singularName: "Theme",
    description: "Colors, fonts and text size for the whole website. Changes go live as soon as you save.",
    icon: "Palette",
    group: "Site",
    customId: { site: "Site theme" },
    permissions: { read: true, edit: true, create: true, delete: false },
    callbacks: publishCallbacks,
    properties: {
        accentColor: {
            name: "Accent color",
            description: "Buttons, links and highlights. Default: #7b2d2d (oxblood). Too-light colors are darkened automatically so text stays readable.",
            dataType: "string",
            Field: ColorField
        },
        surface: {
            name: "Background tone",
            description: "Default: Warm paper.",
            dataType: "string",
            enumValues: { warm: "Warm paper", white: "White", stone: "Cool stone" }
        },
        headingFont: {
            name: "Heading font",
            description: "Titles and headings. Arabic headings always use Noto Naskh Arabic. Default: Newsreader.",
            dataType: "string",
            enumValues: {
                newsreader: "Newsreader (classic serif)",
                lora: "Lora (soft serif)",
                garamond: "EB Garamond (traditional serif)",
                plex: "IBM Plex Sans (same as body text)"
            }
        },
        bodyFont: {
            name: "Body font",
            description: "Paragraphs, menus and buttons. Arabic text always uses IBM Plex Sans Arabic. Default: IBM Plex Sans.",
            dataType: "string",
            enumValues: {
                plex: "IBM Plex Sans",
                "source-sans": "Source Sans 3",
                "noto-sans": "Noto Sans"
            }
        },
        textSize: {
            name: "Text size",
            description: "Scales all text on the site. Default: Normal.",
            dataType: "string",
            enumValues: { normal: "Normal", large: "Large" }
        }
    }
});

const text = (name: string, fallback: string, max: number, multiline = false) => ({
    name,
    description: `Leave blank for the default: "${fallback}"`,
    dataType: "string" as const,
    multiline,
    validation: { max }
});

export const siteTextCollection = buildCollection({
    id: "siteText",
    path: "siteText",
    name: "Site Text",
    singularName: "Site Text",
    description: "Wording on the homepage and page headers. Blank fields use the default. Changes go live as soon as you save.",
    icon: "TextFields",
    group: "Site",
    customId: { site: "Site text" },
    permissions: { read: true, edit: true, create: true, delete: false },
    callbacks: publishCallbacks,
    properties: {
        heroLocation: text("Homepage: line above the title", "Palatine, Illinois", 200),
        heroTitle: text("Homepage: title", "St. Mary's Coptic Orthodox Church", 200),
        heroIntro: {
            name: "Homepage: intro sentence",
            description: "Leave blank to build it automatically from the Sunday service time and the church address.",
            dataType: "string",
            multiline: true,
            validation: { max: 600 }
        },
        heroImage: {
            ...imageProperty("Homepage: main image", "gallery"),
            description: "Leave blank to show the icon of St. Mary. Portrait images work best."
        },
        visitTitle: text("Homepage: 'New here' box title", "New to St. Mary's?", 200),
        visitText: text(
            "Homepage: 'New here' box text",
            "Here is what to expect at a Coptic Orthodox liturgy, how to prepare for communion, and how to find us.",
            600,
            true
        ),
        historyText: {
            name: "About page: History of St. Mary's",
            description: "Markdown. Leave blank for the default paragraph about Fr. Isaac Tanios and today's clergy.",
            dataType: "string",
            markdown: true,
            validation: { max: 5000 }
        },
        sermonsSubtitle: text("Sermons page subtitle", "Recordings from our clergy, in English and Arabic", 200),
        articlesSubtitle: text("Articles page subtitle", "Reflections and teaching from our clergy", 200),
        eventsSubtitle: text("Events page subtitle", "Gatherings, feasts and activities at St. Mary's", 200),
        gallerySubtitle: text("Gallery page subtitle", "Photos from services and community events", 200),
        clergySubtitle: text("Clergy page subtitle", "Our priests, and the founder of St. Mary's", 200),
        aboutSubtitle: text("About page subtitle", "St. Mary's Coptic Orthodox Church in Palatine, Illinois", 200),
        contactSubtitle: text("Contact page subtitle", "How to reach and find St. Mary's", 200)
    }
});

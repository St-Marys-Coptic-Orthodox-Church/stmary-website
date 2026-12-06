import React from "react";
import type { FieldProps } from "@firecms/core";

// A color swatch plus a hex box, with a readability hint. The website darkens
// any accent that's too light to read, so this is guidance, not a hard stop.

const HEX = /^#[0-9a-fA-F]{6}$/;

function luminance(hex: string) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastWithWhite(hex: string) {
    return 1.05 / (luminance(hex) + 0.05);
}

export function ColorField({ value, setValue, property, error, showError, disabled }: FieldProps<string>) {
    const valid = typeof value === "string" && HEX.test(value);
    const ratio = valid ? contrastWithWhite(value) : null;

    return (
        <div className="flex flex-col gap-2 py-2">
            <label className="text-sm font-medium">{property.name}</label>
            <div className="flex items-center gap-3">
                <input
                    type="color"
                    aria-label={`${property.name} picker`}
                    value={valid ? value : "#7b2d2d"}
                    disabled={disabled}
                    onChange={(e) => setValue(e.target.value)}
                    className="h-10 w-14 cursor-pointer rounded border border-surface-300 bg-transparent p-1"
                />
                <input
                    type="text"
                    aria-label={`${property.name} hex code`}
                    placeholder="#7b2d2d"
                    value={value ?? ""}
                    disabled={disabled}
                    onChange={(e) => setValue(e.target.value.trim() || null)}
                    className="h-10 w-32 rounded border border-surface-300 bg-transparent px-3 font-mono text-sm"
                />
                {value && (
                    <button type="button" className="text-sm underline" onClick={() => setValue(null)} disabled={disabled}>
                        Use default
                    </button>
                )}
            </div>
            {property.description && <p className="text-xs opacity-70">{property.description}</p>}
            {ratio !== null && ratio < 4.5 && (
                <p className="text-xs text-amber-600">
                    This color is light for white button text, so the website will show a darker shade of it.
                </p>
            )}
            {showError && error && <p className="text-xs text-red-600">{String(error)}</p>}
        </div>
    );
}

import React from "react";
import type { FieldProps } from "@firecms/core";

/**
 * A date picker that stores the date as text, YYYY-MM-DD. The directory keeps
 * dates this way (the Firestore rules check the format), so FireCMS's own date
 * field, which stores a timestamp, can't be used.
 */
export function DayField({ value, setValue, property, error, showError, disabled }: FieldProps<string>) {
    return (
        <div className="flex flex-col gap-1 py-2">
            <label className="text-sm font-medium">{property.name}</label>
            <div className="flex items-center gap-3">
                <input
                    type="date"
                    aria-label={property.name}
                    value={typeof value === "string" ? value : ""}
                    disabled={disabled}
                    onChange={(e) => setValue(e.target.value || null)}
                    className="h-10 w-48 rounded border border-surface-300 bg-transparent px-3 text-sm"
                />
                {value && !disabled && (
                    <button type="button" className="text-sm underline pointer-coarse:min-h-11 pointer-coarse:px-2" onClick={() => setValue(null)}>
                        Clear
                    </button>
                )}
            </div>
            {property.description && <p className="text-xs opacity-70">{property.description}</p>}
            {showError && error && <p className="text-xs text-red-600">{String(error)}</p>}
        </div>
    );
}

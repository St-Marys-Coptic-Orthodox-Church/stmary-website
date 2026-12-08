/** Small shared pieces for the directory tools pages. */
import React, { useCallback } from "react";
import { useSnackbarController } from "@firecms/core";
import { Button, cls, Typography } from "@firecms/ui";

export function Page({ title, sub, actions, children }: {
    title: string; sub?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode;
}) {
    return <div className="w-full max-w-6xl mx-auto p-4 md:p-7 flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
                <h1 className="font-headers text-2xl md:text-3xl font-normal tracking-[-0.01em] text-text-primary dark:text-text-primary-dark">{title}</h1>
                {sub && <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-1">{sub}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
        {children}
    </div>;
}

export function Panel({ title, children, className = "" }: { title?: React.ReactNode; children: React.ReactNode; className?: string }) {
    return <section className={"rounded-xl bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(31,27,22,0.04)] dark:shadow-none p-5 flex flex-col gap-3 " + className}>
        {title && <h2 className="text-[15px] font-medium text-text-primary dark:text-text-primary-dark">{title}</h2>}
        {children}
    </section>;
}

export const Note = ({ children, className = "" }: { children: React.ReactNode; className?: string }) =>
    <Typography variant="caption" color="secondary" className={className}>{children}</Typography>;

/** On touch screens, at least 44px tall so a finger can hit it. Mouse layouts are unchanged. */
export const tap = "pointer-coarse:min-h-11";

export function Btn({ ghost, danger, small = true, className, ...props }: React.ComponentProps<typeof Button> & { ghost?: boolean; danger?: boolean; small?: boolean }) {
    return <Button size={small ? "small" : "medium"} variant={ghost ? "text" : danger ? "outlined" : "filled"}
                   color={danger ? "error" : "primary"} className={cls(tap, className)} {...props}/>;
}

/** Plain inputs styled to sit with FireCMS. */
export const inputClass = "rounded-lg border border-black/[0.12] dark:border-white/[0.12] bg-surface-accent-50 dark:bg-surface-900 px-3 py-1.5 text-sm " + tap;

/** Full width on phones, its own width from `sm` up. */
export const phoneFull = "max-sm:w-full max-sm:max-w-none";

/**
 * A table scrolls sideways inside this box instead of pushing the whole page wider. A flex
 * column, so the table stretches to the full width as it did without the box.
 */
export const TableBox = ({ children }: { children: React.ReactNode }) =>
    <div className="w-full overflow-x-auto flex flex-col">{children}</div>;

/**
 * Classes for a table that turns into stacked rows below 1024px, where FireCMS also switches
 * to its small layout: the header hides, and each row's cells sit one under the other. Give
 * cells a `<StackLabel>` so each value keeps its column name. Wider, it's an ordinary table.
 */
export const stackOnSmall = "max-lg:block max-lg:w-full max-lg:[&_thead]:hidden max-lg:[&_tbody]:block "
    + "max-lg:[&_tr]:block max-lg:[&_tr]:px-4 max-lg:[&_tr]:py-2 max-lg:[&_td]:block max-lg:[&_td]:px-0 max-lg:[&_td]:py-1 max-lg:[&_td]:text-left";

/** A cell's column name, shown only while its table is stacked. */
export const StackLabel = ({ children }: { children: React.ReactNode }) =>
    <span className="lg:hidden block text-xs text-surface-600 dark:text-surface-400">{children}</span>;

export const Empty = ({ children }: { children: React.ReactNode }) =>
    <Panel><Typography variant="body2" color="secondary">{children}</Typography></Panel>;

/** Show a short message at the bottom of the screen. */
export function useNotify() {
    const snackbar = useSnackbarController();
    return useCallback((message: string, error = false) =>
        snackbar.open({ type: error ? "error" : "success", message }), [snackbar]);
}

/** Run an async action, showing its error (or a success message) as a notice. */
export function useRun() {
    const notify = useNotify();
    return useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
        try {
            await fn();
            if (ok) notify(ok);
            return true;
        } catch (e) {
            console.error(e);
            notify(e instanceof Error ? e.message : String(e), true);
            return false;
        }
    }, [notify]);
}

/** Save text as a file. */
export function download(filename: string, text: string, type = "text/plain") {
    const url = URL.createObjectURL(new Blob([text], { type: type + ";charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Open a page in a new window and print it. Returns false if the browser blocked the window. */
export function printPage(html: string): boolean {
    const w = window.open("", "_blank");
    if (!w) return false;
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
    return true;
}

export const safeName = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "list";

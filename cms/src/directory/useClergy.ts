import { useCallback } from "react";
import { useAuthController } from "@firecms/core";
import { siteUrl } from "../publish";
import { callClergy, type ClergyAction } from "./memberActivity";

/** Calls the website's clergy endpoint as the signed-in CMS user. */
export function useClergy() {
    const authController = useAuthController();
    return useCallback(async <T>(action?: ClergyAction): Promise<T> => {
        const token = await authController.getAuthToken().catch(() => null);
        return callClergy<T>(siteUrl(), token, action);
    }, [authController]);
}

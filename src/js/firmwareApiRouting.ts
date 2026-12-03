const officialBuildApi = "https://build.betaflight.com";
const firmwareApiPrefix = import.meta.env.VITE_FIRMWARE_API_PREFIX as string | undefined;

export function firmwareApiUrl(path: string): string {
    const url = new URL(path, officialBuildApi);
    if (!firmwareApiPrefix || url.origin !== officialBuildApi || !url.pathname.startsWith("/api/")) {
        return url.href;
    }
    if (!url.pathname.startsWith(`${firmwareApiPrefix  }/`)) {
        url.pathname = firmwareApiPrefix + url.pathname.slice("/api".length);
    }
    return url.pathname + url.search + url.hash;
}

export function firmwareBuildLogUrl(key: string): string {
    return firmwareApiUrl(`/api/builds/${  encodeURIComponent(key)  }/log`);
}

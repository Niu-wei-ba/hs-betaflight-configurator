import PresetsRepoIndexed from "./PresetsRepoIndexed";

const PRESET_MIRROR_ORIGINS = new Set(["https://bf.hs-fpv.com", "https://betaflight.hs-fpv.com"]);

export default class PresetsWebsiteRepo extends PresetsRepoIndexed {
    /**
     * @param {string} url
     * @param {boolean} official
     * @param {string} name
     */
    constructor(url, official, name) {
        let correctUrl = url.trim();

        if (!correctUrl.endsWith("/")) {
            correctUrl += "/";
        }

        const origin = globalThis.location?.origin;
        const urlRaw =
            official && PRESET_MIRROR_ORIGINS.has(origin) ? `${origin}/presets/firmware-presets/` : correctUrl;

        // Saved favorites use the canonical online URL as their key.
        super(urlRaw, correctUrl, official, name);
    }
}

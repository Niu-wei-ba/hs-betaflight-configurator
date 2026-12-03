import "../css/version-picker.css";

const versions = [
    { path: "2026.12.1", label: "2026.12.1" },
    { path: "2026.6.1", label: "2026.6.2" },
    { path: "2025.12.2", label: "2025.12.2" },
];

const pickerId = "version-picker-link";
const channel = globalThis.location?.pathname.match(/^\/v\/([^/]+)(?:\/|$)/)?.[1];
export const hasHostedVersionPicker = Boolean(
    import.meta.env.VITE_VERSION_PORTAL_URL && versions.some(({ path }) => path === channel),
);

function rememberVersion(path: string) {
    try {
        localStorage.setItem("bf-configurator-version", path);
    } catch {
        // The version remains reachable when browser storage is unavailable.
    }
}

function createVersionPicker(): HTMLDetailsElement {
    const picker = document.createElement("details");
    picker.id = pickerId;
    picker.className = "hosted-version-picker";

    const trigger = document.createElement("summary");
    trigger.textContent = "切换版本";
    picker.append(trigger);

    const supportsNewerVersions = Boolean(
        window.Proxy && window.AbortController && window.URLSearchParams && window.CSS?.supports("display", "grid"),
    );
    const list = document.createElement("ul");
    list.setAttribute("aria-label", "地面站版本");
    for (const version of versions) {
        const item = document.createElement("li");
        const current = version.path === channel;
        const unavailable = !current && !supportsNewerVersions && version.path !== "2025.12.2";
        const label = document.createElement(current || unavailable ? "span" : "a");
        if (label instanceof HTMLAnchorElement) {
            label.href = "/v/" + version.path + "/";
            label.addEventListener("click", () => rememberVersion(version.path));
        } else if (current) {
            label.setAttribute("aria-current", "page");
        } else {
            label.setAttribute("aria-disabled", "true");
        }
        const name = document.createElement("span");
        name.textContent = version.label;
        label.append(name);
        if (current) {
            const badge = document.createElement("small");
            badge.className = "hosted-version-picker__current";
            badge.textContent = "当前";
            label.append(badge);
        } else if (unavailable) {
            label.setAttribute("aria-label", version.label + "，需更新浏览器");
        }
        item.append(label);
        list.append(item);
    }
    picker.append(list);

    document.addEventListener("click", (event) => {
        if (event.target instanceof Node && !picker.contains(event.target)) {
            picker.open = false;
        }
    });
    picker.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && picker.open) {
            picker.open = false;
            trigger.focus();
        }
    });
    picker.addEventListener("focusout", (event) => {
        if (event.relatedTarget instanceof Node && !picker.contains(event.relatedTarget)) {
            picker.open = false;
        }
    });

    return picker;
}

export function placeVersionPicker(host: unknown) {
    if (!hasHostedVersionPicker) {
        return;
    }

    const container = host instanceof HTMLElement ? host : document.body;
    const picker = (document.getElementById(pickerId) as HTMLDetailsElement | null) ?? createVersionPicker();
    if (picker.parentElement !== container) {
        picker.open = false;
        picker.classList.toggle("hosted-version-picker--floating", container === document.body);
        container.append(picker);
    }
}

function initializeVersionPicker() {
    if (!document.getElementById(pickerId)) {
        placeVersionPicker(null);
    }
}

if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initializeVersionPicker, { once: true });
    } else {
        initializeVersionPicker();
    }
}

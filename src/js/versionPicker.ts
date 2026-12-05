import "../css/version-picker.css";

const versions = [
    { path: "2026.12.1", label: "2026.12.1" },
    { path: "2026.6.1", label: "2026.6.2" },
    { path: "2025.12.2", label: "2025.12.2" },
];

const channel = globalThis.location?.pathname.match(/^\/v\/([^/]+)(?:\/|$)/)?.[1];
export const hasHostedVersionPicker = Boolean(
    import.meta.env.VITE_VERSION_PORTAL_URL && versions.some(({ path }) => path === channel),
);

export function rememberVersion(path: string) {
    try {
        localStorage.setItem("bf-configurator-version", path);
    } catch {
        // The version remains reachable when browser storage is unavailable.
    }
}

function createVersionList(): HTMLUListElement {
    const supportsNewerVersions = Boolean(
        window.Proxy && window.AbortController && window.URLSearchParams && window.CSS?.supports("display", "grid"),
    );
    const list = document.createElement("ul");
    for (const version of versions) {
        const item = document.createElement("li");
        const current = version.path === channel;
        const unavailable = !current && !supportsNewerVersions && version.path !== "2025.12.2";
        const label = document.createElement(current || unavailable ? "span" : "a");
        if (label instanceof HTMLAnchorElement) {
            label.href = `/v/${version.path}/`;
            label.addEventListener("click", () => rememberVersion(version.path));
        } else if (current) {
            label.setAttribute("aria-current", "page");
        } else {
            label.setAttribute("aria-disabled", "true");
            label.setAttribute("aria-label", `${version.label}，需更新浏览器`);
        }
        const name = document.createElement("span");
        name.textContent = version.label;
        label.append(name);
        if (current) {
            const badge = document.createElement("small");
            badge.className = "hosted-version-picker__current";
            badge.textContent = "当前";
            label.append(badge);
        }
        item.append(label);
        list.append(item);
    }
    return list;
}

function createVersionPicker() {
    const element = document.createElement("div");
    element.className = "hosted-version-switcher";

    const inlinePicker = document.createElement("nav");
    inlinePicker.className = "hosted-version-picker__inline";
    inlinePicker.setAttribute("aria-label", "地面站版本");
    inlinePicker.append(createVersionList());

    const dropdown = document.createElement("details");
    dropdown.id = "version-picker-link";
    dropdown.className = "hosted-version-picker";
    const trigger = document.createElement("summary");
    trigger.textContent = "切换版本";
    const menu = createVersionList();
    menu.setAttribute("aria-label", "地面站版本");
    dropdown.append(trigger, menu);
    dropdown.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && dropdown.open) {
            dropdown.open = false;
            trigger.focus();
        }
    });
    dropdown.addEventListener("focusout", (event) => {
        if (event.relatedTarget instanceof Node && !dropdown.contains(event.relatedTarget)) {
            dropdown.open = false;
        }
    });
    element.append(inlinePicker, dropdown);
    return { element, dropdown };
}

let activePicker: ReturnType<typeof createVersionPicker> | undefined;

function closeOnOutsideClick(event: MouseEvent) {
    const dropdown = activePicker?.dropdown;
    if (dropdown?.open && event.target instanceof Node && !dropdown.contains(event.target)) {
        dropdown.open = false;
    }
}

export function placeVersionPicker(host: unknown) {
    if (!(host instanceof HTMLElement)) {
        document.removeEventListener("click", closeOnOutsideClick);
        activePicker?.element.remove();
        activePicker = undefined;
        return;
    }

    if (!activePicker) {
        activePicker = createVersionPicker();
        document.addEventListener("click", closeOnOutsideClick);
    }
    if (activePicker.element.parentElement !== host) {
        host.append(activePicker.element);
    }
}

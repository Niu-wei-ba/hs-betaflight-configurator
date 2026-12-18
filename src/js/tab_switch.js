import { canLeaveRadio } from "./edgetx/leave";
import GUI from "./gui.js";
import CONFIGURATOR from "./data_storage.js";
import { i18n } from "./localization.js";
import { gui_log } from "./gui_log.js";
import { set as setConfig } from "./ConfigStorage.js";
import { checkSetupAnalytics } from "./Analytics.js";
import { mountVueTab, vueTabState } from "./vue_tab_mounter.js";
import { sidebarItems } from "../components/sidebar/sidebar_items.js";

function defaultLabel(tabKey) {
    const item = sidebarItems.find((i) => (i.tab ?? i.key) === tabKey);
    return item ? i18n.getMessage(item.i18n) : tabKey;
}

function canSwitchTab(requiresConnection) {
    if (requiresConnection && !CONFIGURATOR.connectionValid) {
        gui_log(i18n.getMessage("tabSwitchConnectionRequired"));
        return false;
    }
    if (GUI.connect_lock) {
        gui_log(i18n.getMessage("tabSwitchWaitForOperation"));
        return false;
    }
    if (GUI.flashingInProgress) {
        gui_log(i18n.getMessage("tabSwitchWaitForOperation"));
        return false;
    }
    return true;
}

function handleDisallowedTab(tabKey, tabLabel) {
    if (tabKey !== "firmware_flasher") {
        gui_log(i18n.getMessage("tabSwitchUpgradeRequired", [tabLabel]));
        return;
    }
    if (GUI.connected_to || GUI.connecting_to) {
        GUI.pendingTab = "firmware_flasher";
        import("./serial_backend.js").then(({ connectDisconnect }) => connectDisconnect());
    } else {
        switchTab("firmware_flasher", { mode: "disconnected", label: tabLabel });
    }
}

export function switchTab(tabKey, options = {}) {
    if (
        CONFIGURATOR.supportSnapshotMode &&
        ["cli", "presets", "autotune", "flight_plan", "backups", "logging"].includes(tabKey)
    ) {
        gui_log("支持快照只读，此功能不可用。");
        return false;
    }
    const mode = options.mode ?? "disconnected";
    const label = options.label ?? defaultLabel(tabKey);

    // Dedup only when the target is both the active tab and actually mounted: after
    // unmountVueTab() the content area is blank while GUI.active_tab still names the
    // old tab, and refusing to remount would leave it blank.
    const alreadyMounted = GUI.active_tab === tabKey && vueTabState.activeTabName === tabKey;
    if (alreadyMounted || GUI.tab_switch_in_progress) {
        return false;
    }

    const requiresConnection = mode === "connected" || mode === "cli";
    if (!canSwitchTab(requiresConnection) || !canLeaveRadio()) {
        return false;
    }

    if (mode === "cli" && CONFIGURATOR.supportSnapshotCaptureInProgress) {
        gui_log(i18n.getMessage("supportSnapshotCaptureInProgress"));
        return false;
    }

    const isLoginSectionTab = mode === "loggedin";
    if ((!isLoginSectionTab || tabKey === "esc_melody") && !GUI.isTabAllowed(tabKey)) {
        if (tabKey !== "esc_melody") {
            handleDisallowedTab(tabKey, label);
        }
        return false;
    }

    if (mode === "connected" && tabKey !== "cli") {
        setConfig({ lastTab: `tab_${tabKey}` });
    }

    GUI.tab_switch_in_progress = true;
    GUI.tab_switch_cleanup(function () {
        checkSetupAnalytics(function (analyticsService) {
            analyticsService.sendAppView(tabKey);
        });

        const contentReady = () => {
            GUI.tab_switch_in_progress = false;
        };

        if (!mountVueTab(tabKey, contentReady)) {
            console.log(`Tab not found: ${tabKey}`);
            GUI.tab_switch_in_progress = false;
        }
    });

    return true;
}

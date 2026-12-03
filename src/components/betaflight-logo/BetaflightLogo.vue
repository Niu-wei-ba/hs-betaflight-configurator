<template>
    <div class="logo" :title="tooltip">
        <div class="brand_line">
            <img class="brand_mark" :src="logoUrl" alt="" />
            <div class="brand">{{ brandName }}</div>
        </div>
        <div class="logo_text">{{ tooltip }}</div>
    </div>
</template>

<script lang="ts">
import { computed, defineComponent } from "vue";
import { i18n } from "../../js/localization";
import logoUrl from "../../images/hs-logo.png";

export default defineComponent({
    props: {
        configuratorVersion: {
            type: String,
            required: true,
        },
        firmwareVersion: {
            type: String,
            default: "",
        },
        firmwareId: {
            type: String,
            default: "",
        },
        hardwareId: {
            type: String,
            default: "",
        },
    },
    setup(props) {
        const tooltip = computed(() => {
            const lines = [`${i18n.getMessage("versionLabelConfigurator")}: ${props.configuratorVersion}`];
            if (props.firmwareVersion && props.firmwareId) {
                lines.push(`${i18n.getMessage("versionLabelFirmware")}: ${props.firmwareVersion} ${props.firmwareId}`);
            }
            if (props.hardwareId) {
                lines.push(`${i18n.getMessage("versionLabelTarget")}: ${props.hardwareId}`);
            }
            return lines.join("\n");
        });

        return { tooltip, logoUrl, brandName: "花生FPV | Betaflight镜像站" };
    },
});
</script>

<style>
.tab_container .logo {
    display: grid;
    gap: 6px;
    width: 100%;
    box-sizing: border-box;
    margin-bottom: 8px;
    padding: 8px 12px;
    border-inline-start: 3px solid var(--primary-500);
}

.brand_line {
    display: flex;
    align-items: center;
    gap: 10px;
}

.brand_mark {
    width: 32px;
    height: 32px;
    object-fit: contain;
}

.brand {
    min-width: 0;
    font-size: 16px;
    font-weight: 700;
    line-height: 1.25;
}

.logo_text {
    font-size: 10px;
    white-space: pre-line;
}

@media (max-width: 1055px) {
    .tab_container .logo {
        justify-items: center;
        padding-inline: 0;
        border-inline-start: 0;
    }

    .brand,
    .logo_text {
        display: none;
    }
}

@media all and (max-width: 575px), all and (max-width: 950px) and (max-height: 500px) and (orientation: landscape) {
    .tab_container .logo {
        display: none;
    }
}
</style>

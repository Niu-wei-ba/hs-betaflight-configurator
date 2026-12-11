import { i18n } from "@/js/localization";
import type { ApiBuildOption } from "./flasherState";

const releaseLabels = {
    firmwareFlasherShowReleaseOptions: "显示版本选项",
    firmwareFlasherShowReleaseOptionsDescription: "选择要显示的固件版本类型",
    firmwareFlasherOptionLabelShowReleases: "正式版",
    firmwareFlasherOptionLabelShowAllReleases: "正式版和候选正式版",
    firmwareFlasherOptionLabelShowDevelopmentReleases: "开发版",
};

const chineseBuildOptionLabels = new Map([
    ["USE_ACRO_TRAINER", "特技模式训练"],
    ["USE_AKK_SMARTAUDIO", "AKK SmartAudio 修复"],
    ["USE_ALTITUDE_HOLD", "高度保持"],
    ["USE_BATTERY_CONTINUE", "低电压继续飞行"],
    ["USE_CAMERA_CONTROL", "摄像头控制"],
    ["USE_CHIRP", "自动调参扫频"],
    ["USE_DASHBOARD", "仪表盘"],
    ["USE_EMFAT_TOOLS", "EMFAT 文件系统（自动运行、图标）"],
    ["USE_ESCSERIAL_SIMONK", "ESC 串行协议（SimonK，含四线接口）"],
    ["USE_FLIGHT_PLAN", "飞行计划"],
    ["USE_GPS", "GPS 定位"],
    ["USE_LED_STRIP", "LED 灯带"],
    ["USE_LED_STRIP_64", "64 灯 LED 灯带"],
    ["USE_MAG", "磁力计"],
    ["USE_OPTICALFLOW", "光流"],
    ["USE_PINIO", "引脚输入输出"],
    ["USE_PITOT", "空速管"],
    ["USE_POSITION_HOLD", "定点保持"],
    ["USE_RACE_PRO", "竞速模式"],
    ["USE_RANGEFINDER", "测距仪"],
    ["USE_SOFTSERIAL", "软串口"],
    ["USE_SERVOS", "舵机"],
    ["USE_VTX", "图传"],
    ["USE_WING", "固定翼"],
]);

const chineseProtocolLabels = new Map([
    ["", "无"],
    ["USE_OSD_SD", "模拟"],
    ["USE_OSD_HD", "数字"],
]);

export type ReleaseLabelKey = keyof typeof releaseLabels;

export function getReleaseLabel(key: ReleaseLabelKey, translate: (key: string) => string): string {
    return i18n.getCurrentLocale() === "zh-CN" ? releaseLabels[key] : translate(key);
}

export function getProtocolLabel(option: ApiBuildOption): string {
    if (i18n.getCurrentLocale() === "zh-CN") {
        return chineseProtocolLabels.get(option.value) ?? option.name;
    }
    return option.name;
}

export function getGeneralBuildOptionLabel(option: ApiBuildOption): string {
    if (i18n.getCurrentLocale() === "zh-CN") {
        const translation = chineseBuildOptionLabels.get(option.value);
        if (translation) {
            return `${option.name}（${translation}）`;
        }
    }
    return option.name;
}

import { onScopeDispose } from "vue";

let guard: (() => boolean) | undefined;

export function registerUnsavedChangesForComponent(busy: () => boolean, modified: () => boolean) {
    guard = () => !busy() && (!modified() || window.confirm("离开将放弃遥控器待修改项，确认离开？"));
    onScopeDispose(() => {
        guard = undefined;
    });
}

export function canLeaveRadio() {
    return guard?.() ?? true;
}

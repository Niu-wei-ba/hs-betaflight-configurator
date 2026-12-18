<template>
    <div class="qq-group-contact">
        <span class="qq-group-contact__number"
            >群号 <strong>{{ number }}</strong></span
        >
        <button
            type="button"
            class="qq-group-contact__copy"
            :aria-label="`复制 QQ 群号 ${number}`"
            @click="copyGroupNumber"
        >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="8" y="8" width="12" height="12" rx="2" />
                <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
            </svg>
            {{ copied ? "已复制" : "复制群号" }}
        </button>
        <span class="qq-group-contact__feedback" role="status">{{ feedback }}</span>
    </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import BFClipboard from "../../js/Clipboard";

const { number = "942085532" } = defineProps<{ number?: string }>();
const copied = ref(false);
const feedback = ref("");

function copyGroupNumber() {
    copied.value = false;
    feedback.value = "";
    const onFailure = () => {
        feedback.value = "复制失败，请手动复制上方群号。";
    };
    try {
        BFClipboard.writeText(
            number,
            () => {
                copied.value = true;
                feedback.value = "群号已复制。";
            },
            onFailure,
        );
    } catch {
        onFailure();
    }
}
</script>

<style>
.qq-group-contact {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
    color: var(--text);
    font-size: 12px;
    line-height: 1.5;
}

.qq-group-contact__number {
    white-space: nowrap;
    user-select: text;
}

.qq-group-contact__number strong {
    font-variant-numeric: tabular-nums;
}

.qq-group-contact__copy {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 32px;
    padding: 5px 10px;
    border: 1px solid var(--primary-500);
    border-radius: 6px;
    background: var(--primary-transparent-1);
    color: inherit;
    font: inherit;
    white-space: nowrap;
    cursor: pointer;
}

.qq-group-contact__copy:hover {
    background: var(--primary-transparent-2);
}

.qq-group-contact__copy:focus-visible {
    outline: 2px solid var(--primary-500);
    outline-offset: 3px;
}

.qq-group-contact__copy svg {
    width: 14px;
    height: 14px;
}

.qq-group-contact__feedback {
    max-width: 200px;
    font-size: 11px;
    text-align: center;
}

.qq-group-contact__feedback:empty {
    display: none;
}
</style>

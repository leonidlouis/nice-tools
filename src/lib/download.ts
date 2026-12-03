import { sendEvent } from "./analytics";

/** Save a locally generated blob through a temporary object URL. */
export function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    sendEvent("tool_export");
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

"use client";

import { BarcodeGenerator, EanBarcode, UpcBarcode } from "./barcode-views";
import { QrGenerator, QrScanner, VCardQr, WifiQr } from "./qr-views";

const views: Record<string, () => React.ReactNode> = {
    "qr-generator": QrGenerator,
    "wifi-qr": WifiQr,
    "vcard-qr": VCardQr,
    "qr-scanner": QrScanner,
    "barcode-generator": BarcodeGenerator,
    "ean-barcode": EanBarcode,
    "upc-barcode": UpcBarcode,
};

export function CodeWorkspace({ slug }: { slug: string }) {
    const View = views[slug];
    if (!View) throw new Error(`No code workspace for ${slug}.`);
    return <View />;
}

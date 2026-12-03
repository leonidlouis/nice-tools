declare module "brotli/decompress" {
    /** Decode a raw Brotli stream (brotli@1.3.3, pure JS). */
    export default function decompress(data: Uint8Array, outputSize?: number): Uint8Array;
}

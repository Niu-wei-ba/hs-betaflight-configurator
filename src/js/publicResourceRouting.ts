const devResourcePrefix = import.meta.env.VITE_FIRMWARE_API_PREFIX as string | undefined;

export function publicResourceUrl(path: string, upstream: string): string {
    return devResourcePrefix ? devResourcePrefix + path : upstream;
}

export function googleMapTileUrl(layer: "s" | "y"): string {
    const query = `lyrs=${  layer  }&x={x}&y={y}&z={z}`;
    return devResourcePrefix ? `/api/external/maps/google?${  query}` : `https://mt1.google.com/vt/${  query}`;
}

import leaflet from "leaflet";

// Legacy marker plugins read window.L during module evaluation.
Object.assign(window, { L: leaflet });

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SmartBudget",
    short_name: "SmartBudget",
    description:
      "Piattaforma completa per la gestione di budget, entrate, spese, risparmi e fatture.",
    start_url: "/dashboard/mensile",
    display: "standalone",
    background_color: "#1e4b93",
    theme_color: "#17a0b8",
    orientation: "portrait",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

import type { Metadata } from "next";
import { ccShareMeta, MLO_COMMAND_ICONS } from "@/lib/content/mlo-command-meta";

/** MLO Command's own tab and home-screen icon on these pages, and (D97) its own link preview. */
export const metadata: Metadata = { title: { template: "%s — MLO Command Center", default: "MLO Command Center" }, icons: MLO_COMMAND_ICONS, ...ccShareMeta("Sign up", "/sign-up") };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

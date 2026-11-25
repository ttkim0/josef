"use client";

import { useEffect, useState } from "react";
import DotBrain from "./DotBrain";
import { getLayout } from "@/lib/api";
import type { BrainLayout } from "@/lib/types";

export function useLayout() {
  const [layout, setLayout] = useState<BrainLayout | null>(null);
  useEffect(() => { getLayout().then(setLayout).catch(() => {}); }, []);
  return layout;
}

/** Decorative dot-matrix brain for the marketing pages (no scan data). */
export default function AmbientBrain({ views, highlight, theme = "light", className }: { views: string[]; highlight?: number | null; theme?: "light" | "dark"; className?: string }) {
  const layout = useLayout();
  return <DotBrain layout={layout} views={views} theme={theme} ambient highlight={highlight ?? null} className={className} />;
}

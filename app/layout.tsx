import type { Metadata } from "next";
import "@fontsource-variable/inter-tight";
import "@fontsource-variable/urbanist";
import "@fontsource-variable/urbanist/wght-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Josef — predicted brain response for video",
  description: "Upload a video, thumbnail or audio clip and see the second-by-second cortical response a brain-encoding model predicts for it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter-tight/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "@fontsource-variable/newsreader/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "KILN",
  description: "Turns a business idea into a real, operating business.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

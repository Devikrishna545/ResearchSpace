import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { ThemeProvider } from "@/components/theme-provider";
import { themeBootstrapScript } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Research Assistant",
  description: "Local-first multi-agent research workspace"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} /></head>
      <body><ThemeProvider><AuthShell>{children}</AuthShell></ThemeProvider></body>
    </html>
  );
}

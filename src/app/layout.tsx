import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"], display: "swap" });
const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

const description =
  "The next generation of live experiences. Discover festivals and concerts, book tickets and add-ons, and keep it all in one living ticket.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000"),
  applicationName: "gothere",
  title: { default: "gothere — live experiences", template: "%s · gothere" },
  description,
  openGraph: { type: "website", siteName: "gothere", locale: "en_GB", title: "gothere — live experiences", description },
  twitter: { card: "summary_large_image", title: "gothere — live experiences", description },
};

export const viewport: Viewport = {
  themeColor: "#101010",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${geist.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

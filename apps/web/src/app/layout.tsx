import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const serif = Instrument_Serif({
  variable: "--font-instrument",
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Clocked — Pay-Per-Second Expert Calls on Fiber Network",
  description:
    "Book a tutor, developer, or consultant. Stream real CKB or RUSD payments every 10 seconds over Nervos Fiber Network, and stop the meter the moment you hang up.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${serif.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-[#FAF9F6] text-[#141413] antialiased selection:bg-[#0D7A5F]/15 selection:text-[#0D7A5F]">
        {children}
      </body>
    </html>
  );
}

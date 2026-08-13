import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SentinelReader",
  description:
    "Read Sentinel eval-harness log artifacts — verdicts, rubric judgements, trials and agent trajectories.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      /*
       * The theme script below writes to this element before hydration, so React would
       * otherwise report a mismatch on the class attribute.
       */
      suppressHydrationWarning
    >
      <head>
        {/*
         * Applies the stored theme synchronously, as the browser parses the document,
         * so a dark-mode user never sees a white flash. Kept inline and dependency-free
         * for the same reason — anything async is too late.
         */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('sentinel-theme');if(t==='dark'||t==='light'){document.documentElement.classList.add(t)}}catch(e){}})();`,
          }}
        />
      </head>
      {/*
       * Browser extensions commonly inject attributes onto <body> before React
       * hydrates (cz-shortcut-listen, grammarly-*, and friends), which React reports as
       * a hydration mismatch it cannot patch. Nothing we render here is dynamic, so
       * suppressing at this boundary hides only that noise.
       */}
      <body
        suppressHydrationWarning
        className="min-h-full flex flex-col bg-background text-foreground"
      >
        {children}
      </body>
    </html>
  );
}

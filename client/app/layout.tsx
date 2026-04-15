import { Geist, Geist_Mono, Nunito_Sans, Playfair_Display } from "next/font/google"

import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils";
import { MapSidebarProvider } from "@/features/base/map-sidebar-context";

import { AppSidebar } from "@/components/app-sidebar"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Separator } from "@/components/ui/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip";
import { Clock } from "lucide-react";
import TClock from "@/components/ui/clock";
import { ThreatPanel } from "@/features/cop/components/panels/threat";

const playfairDisplayHeading = Playfair_Display({ subsets: ['latin'], variable: '--font-heading' });

const nunitoSans = Nunito_Sans({ subsets: ['latin'], variable: '--font-sans' })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", nunitoSans.variable, playfairDisplayHeading.variable)}
    >
      <body>
        <ThemeProvider>
          <TooltipProvider>

            <MapSidebarProvider>
              <SidebarProvider
                style={
                  {
                    "--sidebar-width": "300px",
                  } as React.CSSProperties
                }
              >
                <AppSidebar />
                <SidebarInset className="flex h-screen flex-col">
                  {/* Header - Tactical Style */}
                  <header className="z-50 sticky top-0 flex shrink-0 items-center gap-3 border-b border-muted-foreground px-4 py-2.5">
                    {/* <SidebarTrigger className="-ml-1" /> */}

                    <div className="flex items-center gap-2 font-mono text-sm tracking-widest text-emerald-400">
                      <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                      OPERATIONS TERMINAL
                    </div>

                    <div className="ml-auto flex items-center justify-end gap-4 text-xs">
                      <TClock />
                      {/* Portal target for ThreatAlertBanner from maps_v16.tsx */}
                      <div id="map-threats-portal" />
                      {/* <ThreatPanel /> */}
                    </div>
                  </header>

                  {/* Map Container - Full remaining height, no padding */}
                  <div className="flex flex-1 overflow-hidden relative p-3">
                    {children}
                  </div>
                </SidebarInset>
              </SidebarProvider>
            </MapSidebarProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}

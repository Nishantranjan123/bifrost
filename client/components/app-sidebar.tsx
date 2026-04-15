"use client"

import * as React from "react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  Ship,
  Map,
  Cloud,
  Hexagon,
  Swords,
  Users,
  Route,
  Zap,
  Thermometer,
  FileText,
  Target,
  ShieldAlert,
} from "lucide-react"
import { useMapSidebar, type MapPanelKey } from "@/features/base/map-sidebar-context"

interface MapNavItem {
  key: MapPanelKey;
  title: string;
  icon: React.ReactNode;
  color: string;
}

const mapNavItems: MapNavItem[] = [
  { key: 'vessels', title: 'Vessels', icon: <Ship className="size-4" />, color: '#22FF88' },
  { key: 'charts', title: 'Charts', icon: <Map className="size-4" />, color: '#00c8ff' },
  { key: 'weather', title: 'Weather', icon: <Cloud className="size-4" />, color: '#22ff88' },
  { key: 'zones', title: 'Zones', icon: <Hexagon className="size-4" />, color: '#ff6600' },
  { key: 'military', title: 'Military', icon: <Swords className="size-4" />, color: '#ff2244' },
  { key: 'contacts', title: 'Contacts', icon: <Users className="size-4" />, color: '#00aaff' },
  { key: 'mission', title: 'Mission', icon: <Route className="size-4" />, color: '#ffee44' },
  { key: 'intel', title: 'Intel', icon: <Zap className="size-4" />, color: '#ff8800' },
  { key: 'metoc', title: 'Metoc', icon: <Thermometer className="size-4" />, color: '#44ffee' },
  { key: 'sitrep', title: 'Sitrep', icon: <FileText className="size-4" />, color: '#bb44ff' },
  { key: 'rings', title: 'Range Rings', icon: <Target className="size-4" />, color: '#22ff88' },
  { key: 'roe', title: 'ROE', icon: <ShieldAlert className="size-4" />, color: '#ffd700' },
]

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { activePanel, togglePanel } = useMapSidebar()
  const { setOpen } = useSidebar()

  return (
    <Sidebar
      collapsible="icon"
      className="overflow-hidden *:data-[sidebar=sidebar]:flex-row border-r border-muted-foreground"
      {...props}
    >
      {/* Icon rail sidebar */}
      <Sidebar
        collapsible="none"
        className="w-[calc(var(--sidebar-width-icon)+1px)]! border-r"
      >
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent className="px-1.5 md:px-0">
              <SidebarMenu>
                {mapNavItems.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      tooltip={{
                        children: item.title,
                        hidden: false,
                      }}
                      onClick={() => {
                        if (activePanel === item.key) {
                          togglePanel(item.key)
                          setOpen(false)
                        } else {
                          togglePanel(item.key)
                          setOpen(true)
                        }
                      }}
                      isActive={activePanel === item.key}
                      className="px-2.5 md:px-2"
                      style={{
                        color: activePanel === item.key ? item.color : undefined,
                      }}
                    >
                      {item.icon}
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter />
      </Sidebar>

      {/* Secondary sidebar - content area for active panel */}
      <Sidebar collapsible="none" className="hidden flex-1 md:flex bg-[rgba(4,10,8,0.97)]">
        <SidebarContent className="p-0">
          {/* Panel content is rendered by the map component via portal */}
          <div id="map-sidebar-content" className="h-full" />
        </SidebarContent>
      </Sidebar>
    </Sidebar>
  )
}

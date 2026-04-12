import TacticalMaritimeMap from "@/features/base/maps_v6"

export default function Page() {
  return (
    <TacticalMaritimeMap zoom={8} showControls={false} className="flex-1" />
  )
}

import TacticalMaritimeMap from "@/features/base/maps_v17";

export default function Page() {
  return (
    <TacticalMaritimeMap zoom={8} showControls={false} className="flex-1" />
  )
}

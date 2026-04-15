import TacticalMaritimeMap from "@/features/base/maps_v16";

export default function Page() {
  return (
    <TacticalMaritimeMap zoom={8} showControls={false} className="flex-1" />
  )
}

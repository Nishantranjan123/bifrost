import TacticalMaritimeMap from "@/features/cop/cop";

export default function Page() {
  return (
    <TacticalMaritimeMap zoom={8} showControls={false} className="flex-1" />
  )
}

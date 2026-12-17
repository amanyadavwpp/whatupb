import FlashChat from "@/components/FlashChat";

export const dynamic = "force-dynamic";

export default async function DeepLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <FlashChat initialCode={code} />;
}

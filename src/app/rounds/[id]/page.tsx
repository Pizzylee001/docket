import { RoundWorkbench } from "@/components/RoundWorkbench";

export const metadata = {
  title: "Evaluation Round Desk | Docket",
  description:
    "Inspect or execute a post-quantum double-blind evaluation round with dual-channel QoreSeal envelopes and ML-DSA-87 ballots.",
};

export default async function RoundDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RoundWorkbench roundIdParam={id} />;
}

import PaymatesApp from "../../paymates-ui/App";

interface PublicActivityPageProps {
  params: Promise<{ activityId: string }>;
}

export default async function PublicActivityPage({ params }: PublicActivityPageProps) {
  const { activityId } = await params;
  return <PaymatesApp publicActivityId={decodeURIComponent(activityId)} />;
}

import { CheckForm } from "@/components/CheckForm";

export default function Check() {
  // Same switch as /api/check (route.ts): off unless CHECK_ENABLED=1. Off → the form says so and its button is disabled.
  const enabled = process.env.CHECK_ENABLED === "1";
  return (
    <>
      <div>
        <h1>Check a token</h1>
        <p>Paste a mint to see its launchpad, its age, its sustained hours and where it stands on its launchpad&apos;s survival curve.</p>
      </div>
      <CheckForm enabled={enabled} />
    </>
  );
}
